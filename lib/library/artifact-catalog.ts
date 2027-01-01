import { createHash, randomUUID } from "node:crypto";
import { BlobNotFoundError, del, head, list, put } from "@vercel/blob";
import { sql } from "drizzle-orm";
import { artifactsPrefix, isSafeScopedArtifactPathname } from "@/agent/lib/artifacts";
import { getPrivateBlobIdentity } from "@/lib/blob/identity";
import { signedPrivateBlobGetUrl } from "@/lib/blob/private";
import { db } from "@/lib/db/client";

export const MAX_OFFLINE_BLOB_BYTES = 64 * 1024 * 1024;
export const artifactDigest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export type ArtifactState = "available" | "onlineOnly" | "missingSource" | "deleted";
export type CatalogArtifact = {
  pathname: string; generation: string; state: ArtifactState; objectPath: string | null;
  digest: string | null; size: number | null; etag: string | null; uploadedAt: string;
};
const columns = sql`pathname, generation::text, state, object_path AS "objectPath",
  digest, size::float8, etag, uploaded_at::text AS "uploadedAt"`;
const canonical = (row: CatalogArtifact) => ({ ...row, uploadedAt: new Date(row.uploadedAt).toISOString() });

export function scopedArtifactPrefix(userId: string, pathname?: string) {
  const prefix = artifactsPrefix({ principalType: "user", principalId: userId });
  if (!prefix || pathname !== undefined && (pathname.length > 4000 || /[?#\p{Cc}]/u.test(pathname)
    || pathname !== pathname.trimEnd() || !isSafeScopedArtifactPathname(pathname, prefix))) return null;
  return prefix;
}

export async function catalogArtifact(userId: string, pathname: string): Promise<CatalogArtifact | null> {
  if (!scopedArtifactPrefix(userId, pathname)) return null;
  const { rows } = await db.execute<CatalogArtifact>(sql`
    SELECT ${columns} FROM desktop_artifact WHERE user_id = ${userId} AND pathname = ${pathname}`);
  return rows[0] ? canonical(rows[0]) : null;
}

export async function catalogArtifacts(userId: string, pathnames: readonly string[]) {
  if (!pathnames.length) return new Map<string, CatalogArtifact>();
  const { rows } = await db.execute<CatalogArtifact>(sql`
    SELECT ${columns} FROM desktop_artifact WHERE user_id = ${userId}
      AND pathname IN (SELECT jsonb_array_elements_text(${JSON.stringify(pathnames)}::jsonb))`);
  return new Map(rows.map(row => [row.pathname, canonical(row)]));
}

export async function artifactObjectPath(userId: string, pathname: string): Promise<string | null> {
  if (!scopedArtifactPrefix(userId, pathname)) return null;
  const row = await catalogArtifact(userId, pathname);
  return row ? row.objectPath : pathname;
}

export async function readArtifactText(userId: string, pathname: string) {
  const object = await artifactObjectPath(userId, pathname);
  const result = object ? await getPrivateBlobIdentity(object) : null;
  return result?.statusCode === 200 ? new Response(result.stream).text() : null;
}

export async function legacyArtifactMetadata(pathname: string, signal?: AbortSignal) {
  try { return await head(pathname, { abortSignal: signal }); }
  catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }
}

export class ArtifactConflict extends Error {
  constructor() { super("The file changed. Sync and reopen it before trying again."); }
}

type ProjectWrite = { id: string; title: string; linkId?: string };

/** Allocate a never-reused object path before sending bytes. */
export async function reserveArtifactObject(userId: string, pathname: string) {
  await db.execute(sql`INSERT INTO desktop_artifact_object (user_id, object_path) VALUES (${userId}, ${pathname})`);
}

export async function writeArtifact(input: {
  userId: string; pathname: string; body: string | Uint8Array; contentType: string; signal?: AbortSignal;
  createOnly?: boolean; ifMatch?: string; project?: ProjectWrite; signGet?: boolean;
}) {
  const { userId, pathname, contentType, signal, project } = input;
  const prefix = scopedArtifactPrefix(userId, pathname);
  if (!prefix) throw new Error("Invalid artifact path.");
  const bytes = typeof input.body === "string" ? Buffer.from(input.body) : Buffer.from(input.body.buffer, input.body.byteOffset, input.body.byteLength);
  const digest = artifactDigest(bytes);
  const current = await catalogArtifact(userId, pathname);
  const legacy = !current && (input.createOnly || input.ifMatch) ? await legacyArtifactMetadata(pathname, signal) : null;
  if (input.ifMatch !== undefined && input.ifMatch !== (current?.etag ?? legacy?.etag)) throw new ArtifactConflict();
  if (input.createOnly && (current || legacy)) {
    if (current?.digest === digest && current.etag) return { pathname, etag: current.etag, uploadedAt: current.uploadedAt };
    if (!current && legacy?.size === bytes.length) {
      const read = await getPrivateBlobIdentity(pathname, { abortSignal: signal });
      if (read?.statusCode === 200 && read.blob.etag === legacy.etag && read.blob.size === bytes.length
        && Buffer.from(await new Response(read.stream).arrayBuffer()).equals(bytes)
        && !(await catalogArtifact(userId, pathname))) {
        return { pathname, etag: legacy.etag, uploadedAt: legacy.uploadedAt.toISOString() };
      }
      if (read?.statusCode === 200) await read.stream.cancel().catch(() => undefined);
    }
    throw new ArtifactConflict();
  }
  // An editable request can never recreate a delete. A new agent/editor
  // write which deliberately begins after deletion may recreate the slug.
  if (current?.state === "deleted" && (input.ifMatch !== undefined || pathname.startsWith(`${prefix}uploads/`))) {
    throw new ArtifactConflict();
  }
  if (!project && !input.signGet && current?.digest === digest && current.etag && current.objectPath) {
    return { pathname, etag: current.etag, uploadedAt: current.uploadedAt };
  }
  const generation = randomUUID();
  const objectPath = `artifacts/revisions/${prefix.slice("artifacts/".length)}${generation}`;
  await reserveArtifactObject(userId, objectPath);
  const blob = await put(objectPath, bytes, {
    access: "private", contentType, allowOverwrite: false, addRandomSuffix: false,
    abortSignal: signal ?? AbortSignal.timeout(60_000),
  });
  const uploadedAt = new Date().toISOString();
  const state = bytes.length > MAX_OFFLINE_BLOB_BYTES ? "onlineOnly" : "available";
  const { rows } = await db.execute<{ pathname: string }>(sql`
    WITH authorized AS MATERIALIZED (
      ${project ? sql`SELECT id FROM project WHERE id = ${project.id} AND user_id = ${userId} FOR SHARE`
        : sql`SELECT 1` }
    ), existing_link AS MATERIALIZED (
      ${project?.linkId ? sql`SELECT id FROM project_artifact WHERE project_id = ${project.id}
        AND user_id = ${userId} AND id = ${project.linkId} AND pathname = ${pathname} FOR UPDATE`
        : sql`SELECT 1`}
    ), allocated AS MATERIALIZED (
      SELECT object_path FROM desktop_artifact_object
      WHERE user_id = ${userId} AND object_path = ${objectPath}
        AND collect_after IS NOT NULL AND publish_until > clock_timestamp() FOR UPDATE
    ), saved AS (
      INSERT INTO desktop_artifact AS a
        (user_id, pathname, generation, state, object_path, digest, size, etag, uploaded_at)
      SELECT ${userId}, ${pathname}, ${generation}::uuid, ${state}, object_path,
        ${digest}, ${bytes.length}, ${blob.etag}, ${uploadedAt}::timestamptz FROM allocated
      WHERE EXISTS (SELECT 1 FROM authorized) AND EXISTS (SELECT 1 FROM existing_link)
        ${current ? sql`AND EXISTS (SELECT 1 FROM desktop_artifact WHERE user_id = ${userId}
          AND pathname = ${pathname} AND generation = ${current.generation}::uuid)` : sql``}
      ON CONFLICT (user_id, pathname) DO UPDATE SET generation = excluded.generation,
        state = excluded.state, object_path = excluded.object_path, digest = excluded.digest,
        size = excluded.size, etag = excluded.etag, uploaded_at = excluded.uploaded_at
      WHERE a.generation = ${current?.generation ?? null}::uuid
      RETURNING pathname
    ) ${project ? sql`, linked AS (
      INSERT INTO project_artifact AS a (id, project_id, user_id, pathname, title, sort_order)
      SELECT ${project.linkId ?? randomUUID()}, ${project.id}, ${userId}, pathname, ${project.title},
        (SELECT coalesce(max(sort_order) + 1, 0) FROM project_artifact WHERE project_id = ${project.id})
      FROM saved
      ON CONFLICT (project_id, pathname) DO UPDATE SET title = excluded.title
      WHERE a.user_id = excluded.user_id AND a.title IS DISTINCT FROM excluded.title
    )` : sql`` } SELECT pathname FROM saved`);
  if (!rows.length) {
    const now = input.createOnly ? await catalogArtifact(userId, pathname) : null;
    if (now?.digest === digest && now.etag) return { pathname, etag: now.etag, uploadedAt: now.uploadedAt };
    throw new ArtifactConflict();
  }
  const url = input.signGet ? await signedPrivateBlobGetUrl(objectPath) : blob.url;
  return { pathname, etag: blob.etag, uploadedAt, url, downloadUrl: url };
}

/** Tombstone, detach links, and schedule deletion in the same commit. */
export async function deleteArtifact(userId: string, pathname: string) {
  if (!scopedArtifactPrefix(userId, pathname)) throw new Error("Invalid artifact path.");
  await db.execute(sql`
    WITH tombstone AS (
      INSERT INTO desktop_artifact AS a (user_id, pathname, state, generation, uploaded_at)
      VALUES (${userId}, ${pathname}, 'deleted', ${randomUUID()}::uuid, now())
      ON CONFLICT (user_id, pathname) DO UPDATE SET state = 'deleted', generation = excluded.generation,
        object_path = NULL, digest = NULL, size = NULL, etag = NULL
      WHERE a.state <> 'deleted' RETURNING pathname
    ), links AS (
      DELETE FROM project_artifact WHERE user_id = ${userId} AND pathname IN (SELECT pathname FROM tombstone)
    ), placements AS (
      DELETE FROM file_placement WHERE user_id = ${userId} AND pathname IN (SELECT pathname FROM tombstone)
    ), turns AS (
      DELETE FROM file_chat_turn WHERE user_id = ${userId} AND kind = 'artifact' AND file_id IN (SELECT pathname FROM tombstone)
    )
    INSERT INTO desktop_artifact_object (object_path, user_id, publish_until, collect_after)
    SELECT pathname, ${userId}, now(), now() FROM tombstone ON CONFLICT (object_path) DO NOTHING`);
}

export async function collectRetiredArtifactObjects(userId?: string) {
  const limit = userId ? 24 : 100;
  const deadline = AbortSignal.timeout(userId ? 5_000 : 25_000);
  for (let page = 0; page < (userId ? 1 : 8) && !deadline.aborted; page++) {
    const { rows } = await db.execute<{ object_path: string }>(sql`
      WITH due AS (
        SELECT object_path FROM desktop_artifact_object
        WHERE collect_after <= now() AND publish_until <= now()
          ${userId ? sql`AND user_id = ${userId}` : sql``}
        ORDER BY collect_after LIMIT ${limit} FOR UPDATE SKIP LOCKED
      )
      UPDATE desktop_artifact_object o SET collect_after = clock_timestamp() + interval '10 minutes'
      FROM due WHERE o.object_path = due.object_path RETURNING o.object_path`);
    if (!rows.length) return;
    const paths = rows.map(row => row.object_path);
    await del(paths, { abortSignal: deadline });
    await db.execute(sql`DELETE FROM desktop_artifact_object WHERE object_path IN
      (${sql.join(paths.map(path => sql`${path}`), sql`, `)})`);
    if (paths.length < limit) return;
  }
}

export async function artifactInventoryReady(userId: string) {
  const { rows } = await db.execute(sql`SELECT 1 FROM desktop_artifact_inventory
    WHERE user_id = ${userId} AND phase = 'ready' AND pass = 2`);
  return rows.length > 0;
}

/** Online API compatibility while backfill is incomplete; the sync feed never calls this. */
export async function visibleArtifacts(userId: string, limit?: number) {
  const prefix = scopedArtifactPrefix(userId);
  if (!prefix) return [];
  const [catalog, ready] = await Promise.all([
    db.execute<CatalogArtifact>(sql`SELECT ${columns} FROM desktop_artifact WHERE user_id = ${userId}
      ${limit ? sql`AND state IN ('available', 'onlineOnly') ORDER BY pathname LIMIT ${limit + 1}` : sql``}`),
    artifactInventoryReady(userId),
  ]);
  const items = new Map(catalog.rows.map(row => [row.pathname, canonical(row)]));
  if (!ready) {
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, cursor, limit });
      const known = limit ? await catalogArtifacts(userId, page.blobs.map(blob => blob.pathname)) : items;
      for (const blob of page.blobs) {
        if (known.has(blob.pathname)) continue;
        items.set(blob.pathname, {
          pathname: blob.pathname, generation: "", objectPath: blob.pathname, state: "available",
          size: blob.size, uploadedAt: blob.uploadedAt.toISOString(), digest: null, etag: blob.etag,
        });
      }
      if (limit) break;
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
  return [...items.values()].filter(row => row.state !== "deleted" && row.state !== "missingSource" && row.size !== null);
}
