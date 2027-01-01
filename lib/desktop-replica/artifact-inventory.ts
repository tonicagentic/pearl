import { createHash, randomUUID } from "node:crypto";
import { list } from "@vercel/blob";
import { sql } from "drizzle-orm";
import { getPrivateBlobIdentity } from "@/lib/blob/identity";
import { db } from "@/lib/db/client";
import {
  catalogArtifact, legacyArtifactMetadata, MAX_OFFLINE_BLOB_BYTES, scopedArtifactPrefix,
  type CatalogArtifact,
} from "@/lib/library/artifact-catalog";
import { desktopAttachmentUrl, type Scope } from "./source";

type Phase = "blob" | "links" | "attachments" | "ready";
type Position = { phase: Phase; pass: number; cursor: string | null };
type LegacyMetadata = { pathname: string; size: number; etag: string; uploadedAt: Date };
const batch = 2; // at most two legacy downloads, each bounded at 64 MiB

async function digestObject(path: string, metadata: LegacyMetadata, signal: AbortSignal) {
  const blob = await getPrivateBlobIdentity(path, { abortSignal: signal });
  if (blob?.statusCode !== 200) throw new Error("Legacy Blob changed during inventory.");
  const reader = blob.stream.getReader();
  try {
    if (blob.blob.etag !== metadata.etag || blob.blob.size !== metadata.size ||
      blob.blob.pathname !== metadata.pathname) throw new Error("Legacy Blob metadata changed during inventory.");
    const hash = createHash("sha256");
    let remaining = metadata.size;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      remaining -= value.length;
      if (remaining < 0) throw new Error("Legacy Blob exceeded its size.");
      hash.update(value);
    }
    if (remaining !== 0) throw new Error("Legacy Blob ended before its declared size.");
    return hash.digest("hex");
  } finally { await reader.cancel().catch(() => undefined); }
}

async function reconcileArtifact(
  userId: string, pathname: string, metadata: LegacyMetadata | null,
  current: CatalogArtifact | null, signal: AbortSignal,
) {
  // A Blob listing is not authority for removing or replacing an app write.
  if (current?.state === "deleted" || current?.objectPath && current.objectPath !== pathname) return;
  if (metadata && (metadata.pathname !== pathname || !Number.isSafeInteger(metadata.size) || metadata.size < 0)) {
    throw new Error("Invalid legacy artifact metadata.");
  }
  if (metadata && current?.etag === metadata.etag && current.size === metadata.size) return;
  if (!metadata && current?.state === "missingSource") return;
  const state = !metadata ? "missingSource" : metadata.size > MAX_OFFLINE_BLOB_BYTES ? "onlineOnly" : "available";
  const digest = state === "available" && metadata ? await digestObject(pathname, metadata, signal) : null;
  await db.execute(sql`
    INSERT INTO desktop_artifact AS a
      (user_id, pathname, generation, state, object_path, digest, size, etag, uploaded_at)
    VALUES (${userId}, ${pathname}, ${randomUUID()}::uuid, ${state}, ${metadata ? pathname : null},
      ${digest}, ${metadata?.size ?? current?.size ?? null}, ${metadata?.etag ?? null},
      ${metadata?.uploadedAt.toISOString() ?? current?.uploadedAt ?? new Date().toISOString()}::timestamptz)
    ON CONFLICT (user_id, pathname) DO UPDATE SET generation = excluded.generation,
      state = excluded.state, object_path = excluded.object_path, digest = excluded.digest,
      size = excluded.size, etag = excluded.etag, uploaded_at = excluded.uploaded_at
    WHERE a.generation = ${current?.generation ?? null}::uuid`);
}

async function scanStep(scope: Scope, position: Position, signal: AbortSignal): Promise<Position> {
  const user = scope.accountId;
  const prefix = scopedArtifactPrefix(user);
  if (!prefix) throw new Error("No artifact inventory scope.");
  if (position.phase === "blob") {
    const page = await list({ prefix, cursor: position.cursor ?? undefined, limit: batch, abortSignal: signal });
    for (const metadata of page.blobs) {
      if (!scopedArtifactPrefix(user, metadata.pathname)) {
        // An unsupported legacy pathname is not an authoritative removal.
        // Its approved legacy reader is not usable by the desktop protocol.
        continue;
      }
      const current = await catalogArtifact(user, metadata.pathname);
      await reconcileArtifact(user, metadata.pathname, metadata, current, signal);
    }
    if (page.hasMore && (!page.cursor || page.cursor === position.cursor)) throw new Error("Invalid legacy inventory cursor.");
    return page.hasMore ? { ...position, cursor: page.cursor! } : { ...position, phase: "links", cursor: null };
  }
  if (position.phase === "links") {
    const after = position.cursor ?? "";
    const { rows } = await db.execute<{ pathname: string }>(sql`
      (SELECT DISTINCT a.pathname FROM project_artifact a JOIN project p ON p.id = a.project_id
        WHERE a.user_id = ${user} AND p.user_id = ${user} AND a.pathname > ${after}
        ORDER BY a.pathname LIMIT ${batch})
      UNION
      (SELECT pathname FROM desktop_artifact WHERE user_id = ${user} AND pathname > ${after}
        ORDER BY pathname LIMIT ${batch})
      ORDER BY pathname LIMIT ${batch}`);
    for (const { pathname } of rows) {
      if (!scopedArtifactPrefix(user, pathname)) continue;
      const current = await catalogArtifact(user, pathname);
      if (current?.state === "deleted" || current?.objectPath && current.objectPath !== pathname) continue;
      const metadata = await legacyArtifactMetadata(pathname, signal);
      await reconcileArtifact(user, pathname, metadata, current, signal);
    }
    return rows.length === batch
      ? { ...position, cursor: rows.at(-1)!.pathname }
      : { ...position, phase: "attachments", cursor: null };
  }
  if (position.phase === "attachments") {
    const { rows } = await db.execute<{
      id: string; url: string | null; state: string | null; digest: string | null;
      immutable: string | null; size: number;
    }>(sql`
      SELECT id, blob_url AS url, desktop_blob_state AS state, desktop_blob_digest AS digest,
        desktop_blob_path AS immutable, byte_length AS size
      FROM agent_attachment WHERE user_id = ${user} AND id > ${position.cursor ?? ""}
      ORDER BY id LIMIT ${batch}`);
    for (const row of rows) {
      if (row.immutable) continue;
      const path = desktopAttachmentUrl(scope, row.url);
      const metadata = path ? await legacyArtifactMetadata(path, signal) : null;
      const state = !metadata || metadata.size !== row.size
        ? "missingSource" : metadata.size > MAX_OFFLINE_BLOB_BYTES ? "onlineOnly" : "available";
      const digest = state === "available" && metadata && path ? await digestObject(path, metadata, signal) : null;
      if (state === row.state && digest === row.digest) continue;
      await db.execute(sql`
        UPDATE agent_attachment SET desktop_blob_state = ${state}, desktop_blob_digest = ${digest}
        WHERE user_id = ${user} AND id = ${row.id} AND byte_length = ${row.size}
          AND blob_url IS NOT DISTINCT FROM ${row.url} AND desktop_blob_path IS NULL
          AND desktop_blob_state IS NOT DISTINCT FROM ${row.state}
          AND desktop_blob_digest IS NOT DISTINCT FROM ${row.digest}`);
    }
    if (rows.length === batch) return { ...position, cursor: rows.at(-1)!.id };
    return position.pass === 1 ? { phase: "blob", pass: 2, cursor: null }
      : { phase: "ready", pass: 2, cursor: null };
  }
  return position;
}

/** Drive one leased, account-scoped unit. Replays after a dropped request are safe. */
export async function advanceArtifactInventory(scope: Scope, requestSignal?: AbortSignal) {
  const user = scope.accountId;
  const lease = randomUUID();
  const { rows } = await db.execute<Position>(sql`
    INSERT INTO desktop_artifact_inventory AS i (user_id, lease, leased_until)
    VALUES (${user}, ${lease}::uuid, clock_timestamp() + interval '90 seconds')
    ON CONFLICT (user_id) DO UPDATE SET lease = excluded.lease, leased_until = excluded.leased_until
    WHERE i.phase <> 'ready' AND (i.leased_until IS NULL OR i.leased_until <= clock_timestamp())
    RETURNING phase, pass, cursor`);
  const position = rows[0];
  if (!position) {
    const { rows: current } = await db.execute<Position>(sql`
      SELECT phase, pass, cursor FROM desktop_artifact_inventory WHERE user_id = ${user}`);
    return { ready: current[0]?.phase === "ready", busy: current[0]?.phase !== "ready" };
  }
  const timeout = AbortSignal.timeout(25_000);
  try {
    const next = await scanStep(scope, position, requestSignal ? AbortSignal.any([timeout, requestSignal]) : timeout);
    const result = await db.execute<{ phase: Phase }>(sql`
      UPDATE desktop_artifact_inventory SET phase = ${next.phase}, pass = ${next.pass}, cursor = ${next.cursor},
        lease = NULL, leased_until = NULL WHERE user_id = ${user} AND lease = ${lease}::uuid RETURNING phase`);
    return { ready: result.rows[0]?.phase === "ready", busy: !result.rows.length };
  } catch (error) {
    await db.execute(sql`UPDATE desktop_artifact_inventory SET lease = NULL, leased_until = NULL
      WHERE user_id = ${user} AND lease = ${lease}::uuid`).catch(() => undefined);
    throw error;
  }
}
