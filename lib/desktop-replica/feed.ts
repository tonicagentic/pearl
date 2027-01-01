import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { decryptUserField, encryptUserField, getUserDataKeyIfPresent } from "@/lib/crypto/user-envelope";
import { db } from "@/lib/db/client";
import { ResetDesktopCursor } from "./checkpoints";
import type { DesktopRecord, Scope } from "./source";

type Loader = (scope: Scope, kind: string, key: string) => Promise<DesktopRecord[]>;
type Removal = Pick<DesktopRecord, "kind" | "id" | "revision"> & { revoked: boolean };
type Batch = { changes: DesktopRecord[]; removed: Removal[] };
type Group = { kind: string; key: string; revision: string };
type Change = Group & { seq: string };
type Head = { seq: string; retained: string };

const pageRecords = 24;
const pageBytes = 2 * 1024 * 1024 - 8192; // Reserve space for the envelope and cursor.
const scanLeaseMs = 24 * 60 * 60 * 1000;
const groupLimit = 12;

const position = z.string().regex(/^(0|[1-9]\d{0,18})$/);
const part = z.object({ offset: z.number().int().min(1), revision: position, until: z.number().int() });
const token = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("scan"), base: position, until: z.number().int(),
    key: z.tuple([z.string().max(64), z.string().max(4096)]).optional(), part: part.optional(),
    catalog: position.optional() }),
  z.object({ mode: z.literal("feed"), after: position, upper: position.optional(),
    until: z.number().int().optional(), part: part.optional(), catalog: position.optional() }),
]);
type Cursor = z.infer<typeof token>;
type Inventory = () => Promise<boolean>;

const sign = (secret: string, scope: Scope, body: string) => createHmac("sha256", secret)
  .update("pearl-desktop-feed-v2\0").update(scope.accountId).update("\0").update(body).digest();

function decodeCursor(scope: Scope, cursor: string, secret: string): Cursor {
  if (cursor.length > 16_384) throw new ResetDesktopCursor();
  const [version, body, signature, extra] = cursor.split(".");
  if (version !== "v2" || extra !== undefined || !body || !signature ||
      !/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) {
    throw new ResetDesktopCursor();
  }
  const supplied = Buffer.from(signature, "base64url");
  if (supplied.length !== 32 || !timingSafeEqual(supplied, sign(secret, scope, body))) {
    throw new ResetDesktopCursor();
  }
  try {
    const parsed = token.parse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
    const now = Date.now();
    if ((parsed.until !== undefined && parsed.until <= now) ||
        (parsed.part && parsed.part.until <= now)) throw new ResetDesktopCursor();
    return parsed;
  } catch {
    throw new ResetDesktopCursor();
  }
}

function encodeCursor(scope: Scope, value: Cursor, secret: string): string {
  const body = Buffer.from(JSON.stringify(value)).toString("base64url");
  return `v2.${body}.${sign(secret, scope, body).toString("base64url")}`;
}

async function head(user: string): Promise<Head> {
  const { rows } = await db.execute<Head>(sql`
    SELECT seq::text, retained_from::text AS retained
    FROM desktop_sync_head WHERE user_id = ${user}`);
  return rows[0] ?? { seq: "0", retained: "0" };
}

async function sources(user: string, cursor: Extract<Cursor, { mode: "scan" }>) {
  return (await db.execute<Group>(sql`
    SELECT kind, entity_key AS key, seq::text AS revision FROM desktop_sync_source
    WHERE user_id = ${user}
      ${cursor.key ? cursor.part
        ? sql`AND (kind, entity_key) >= (${cursor.key[0]}, ${cursor.key[1]})`
        : sql`AND (kind, entity_key) > (${cursor.key[0]}, ${cursor.key[1]})` : sql``}
    ORDER BY kind, entity_key LIMIT ${groupLimit + 1}
  `)).rows;
}

async function changesAfter(user: string, after: string, upper: string) {
  return (await db.execute<Change>(sql`
    SELECT c.kind, c.entity_key AS key, s.seq::text AS revision, c.seq::text AS seq
    FROM desktop_sync_change c JOIN desktop_sync_source s
      ON (s.user_id, s.kind, s.entity_key) = (c.user_id, c.kind, c.entity_key)
    WHERE c.user_id = ${user} AND c.seq > ${after}::bigint AND c.seq <= ${upper}::bigint
    ORDER BY c.seq LIMIT ${groupLimit + 1}
  `)).rows;
}

function batchBytes(batch: Batch) {
  return Buffer.byteLength(JSON.stringify(batch));
}

function splitRecords(changes: DesktopRecord[], removed: Removal[]): Batch[] {
  const batches: Batch[] = [];
  let batch: Batch = { changes: [], removed: [] };
  let bytes = batchBytes(batch);
  for (const [kind, records] of [["removed", removed], ["changes", changes]] as const) {
    for (const record of records) {
      const size = Buffer.byteLength(JSON.stringify(record)) + 1;
      if (size + batchBytes({ changes: [], removed: [] }) > pageBytes) {
        throw new Error("Desktop source returned an oversized record");
      }
      if (bytes + size > pageBytes || batch.changes.length + batch.removed.length === pageRecords) {
        batches.push(batch);
        batch = { changes: [], removed: [] };
        bytes = batchBytes(batch);
      }
      if (kind === "removed") batch.removed.push(record as Removal);
      else batch.changes.push(record as DesktopRecord);
      bytes += size;
    }
  }
  batches.push(batch);
  return batches;
}

type Cached = { payload: string; total: number; expires_ms: string };
class ProjectionChanged extends Error {}

async function readCached(user: string, group: Group, offset: number): Promise<Cached | undefined> {
  return (await db.execute<Cached>(sql`
    SELECT p.payload, p.total, floor(extract(epoch FROM p.expires_at) * 1000)::text AS expires_ms
    FROM desktop_sync_projection_page p JOIN desktop_sync_source s
      ON (s.user_id, s.kind, s.entity_key, s.seq) = (p.user_id, p.kind, p.entity_key, p.seq)
    WHERE p.user_id = ${user} AND p.kind = ${group.kind} AND p.entity_key = ${group.key}
      AND p.seq = ${group.revision}::bigint AND p.page = ${offset}
      AND p.expires_at > now()
  `)).rows[0];
}

const building = new Map<string, Promise<void>>();
const recordKey = (row: Pick<DesktopRecord, "kind" | "id">) => JSON.stringify([row.kind, row.id]);

async function buildProjection(scope: Scope, group: Group, load: Loader) {
  const user = scope.accountId;
  const rows = await load(scope, group.kind, group.key);
  const keys = new Set(rows.map(recordKey));
  if (keys.size !== rows.length) throw new Error("Duplicate desktop projection record");
  const previous = (await db.execute<Pick<DesktopRecord, "kind" | "id" | "revision">>(sql`
    SELECT record_kind AS kind, record_key AS id, revision FROM desktop_sync_projection_key
    WHERE user_id = ${user} AND kind = ${group.kind} AND entity_key = ${group.key}
    ORDER BY record_kind, record_key
  `)).rows;
  const removed = previous.filter(record => !keys.has(recordKey(record))).map(record => ({
    ...record, revoked: record.kind !== "memory",
  }));
  const batches = splitRecords(rows, removed);
  const dataKey = group.kind === "memory" && rows.length ? await getUserDataKeyIfPresent(user) : null;
  if (group.kind === "memory" && rows.length && !dataKey) throw new Error("Desktop memory key unavailable");
  const pages = batches.map((batch, page) => {
    const plaintext = JSON.stringify(batch);
    return { page, payload: dataKey ? encryptUserField(plaintext, dataKey) : plaintext };
  });
  const versions = rows.map(({ kind, id, revision }) => ({ kind, id, revision }));
  // The domain trigger cannot change source revision while this statement
  // publishes the projection. No application transaction is required.
  await db.execute(sql`
    WITH current_source AS MATERIALIZED (
      SELECT user_id, kind, entity_key, seq FROM desktop_sync_source
      WHERE user_id = ${user} AND kind = ${group.kind} AND entity_key = ${group.key}
        AND seq = ${group.revision}::bigint FOR SHARE
    ), versions AS MATERIALIZED (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(versions)}::jsonb) AS v(kind text, id text, revision text)
    ), remove_keys AS (
      UPDATE desktop_sync_projection_key k SET removed_at = now(), removed_seq = s.seq
      FROM current_source s
      WHERE (k.user_id, k.kind, k.entity_key) = (s.user_id, s.kind, s.entity_key)
        AND k.removed_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM versions v WHERE (v.kind, v.id) = (k.record_kind, k.record_key))
    ), remember_keys AS (
      INSERT INTO desktop_sync_projection_key (user_id, kind, entity_key, record_kind, record_key, revision)
      SELECT s.user_id, s.kind, s.entity_key, v.kind, v.id, v.revision FROM current_source s CROSS JOIN versions v
      ON CONFLICT (user_id, kind, entity_key, record_kind, record_key) DO UPDATE
        SET revision = excluded.revision, removed_at = NULL, removed_seq = NULL
    )
    INSERT INTO desktop_sync_projection_page (user_id, kind, entity_key, seq, page, total, payload)
    SELECT s.user_id, s.kind, s.entity_key, s.seq, p.page, ${pages.length}, p.payload
    FROM current_source s CROSS JOIN jsonb_to_recordset(${JSON.stringify(pages)}::jsonb) AS p(page int, payload text)
    ON CONFLICT (user_id, kind, entity_key, seq, page) DO UPDATE
      SET total = excluded.total, payload = excluded.payload, expires_at = now() + interval '1 day'
    WHERE desktop_sync_projection_page.expires_at <= now()
  `);
}

async function projection(scope: Scope, group: Group, offset: number, load: Loader): Promise<{
  batch: Batch; total: number; until: number;
}> {
  let cached = await readCached(scope.accountId, group, offset);
  if (!cached) {
    // A continuation must not splice in newly regenerated pages. If the
    // group actually changed, the caller restarts it at offset 0.
    if (offset > 0) throw new ProjectionChanged();
    const key = JSON.stringify([scope.accountId, group.kind, group.key, group.revision]);
    let task = building.get(key);
    if (!task) {
      task = buildProjection(scope, group, load).finally(() => building.delete(key));
      building.set(key, task);
    }
    await task;
    cached = await readCached(scope.accountId, group, offset);
    if (!cached) throw new ProjectionChanged();
  }
  const payload = cached.payload.startsWith("{") ? cached.payload
    : decryptUserField(cached.payload, await getUserDataKeyIfPresent(scope.accountId));
  return { batch: JSON.parse(payload) as Batch, total: cached.total, until: Number(cached.expires_ms) };
}

export async function desktopFeed(scope: Scope, raw: string | null, secret: string, load: Loader, inventory?: Inventory) {
  let step: Promise<boolean> | undefined;
  const prepare = inventory ? () => step ??= inventory() : undefined;
  try {
    return await feedOnce(scope, raw, secret, load, prepare);
  } catch (error) {
    // Lazy memory import, an edit, or a revocation can race the projection.
    // Re-read the same cursor once against the newer committed stamp.
    if (!(error instanceof ProjectionChanged)) throw error;
    return feedOnce(scope, raw, secret, load, prepare);
  }
}

async function feedOnce(scope: Scope, raw: string | null, secret: string, load: Loader, inventory?: Inventory) {
  const user = scope.accountId;
  let cursor = raw ? decodeCursor(scope, raw, secret) : undefined;
  // Only provisional cursors do reconciliation. Persist a fence so a fully
  // caught-up cursor needs no inventory query, even across instances.
  const finishedInventory = cursor?.catalog === undefined && await inventory?.();
  const initialHead = await head(user);
  const catalog = cursor?.catalog ?? (finishedInventory ? initialHead.seq : undefined);
  cursor ??= { mode: "scan", base: initialHead.seq, until: Date.now() + scanLeaseMs };
  const sequence = cursor.mode === "scan" ? cursor.base : cursor.after;
  if (BigInt(sequence) < BigInt(initialHead.retained) || BigInt(sequence) > BigInt(initialHead.seq)) {
    throw new ResetDesktopCursor();
  }
  const response: Batch = { changes: [], removed: [] };
  const seen = new Set<string>();

  function append(batch: Batch) {
    const count = response.changes.length + response.removed.length;
    if (count && (count + batch.changes.length + batch.removed.length > pageRecords ||
        batchBytes(response) + batchBytes(batch) > pageBytes)) return false;
    response.changes.push(...batch.changes);
    response.removed.push(...batch.removed);
    return true;
  }

  let hasMore = true;
  if (cursor.mode === "scan") {
    const groups = await sources(user, cursor);
    for (const group of groups.slice(0, groupLimit)) {
      const offset: number = cursor.part?.revision === group.revision ? cursor.part.offset : 0;
      const { batch, total, until } = await projection(scope, group, offset, load);
      if (!append(batch)) break;
      cursor = { ...cursor, key: [group.kind, group.key],
        part: offset + 1 < total ? { offset: offset + 1, revision: group.revision, until } : undefined };
      if (cursor.part) break;
    }
    const last = groups.at(-1);
    if (!last || (!cursor.part && cursor.key?.[0] === last.kind && cursor.key[1] === last.key)) {
      // Capture after enumeration so concurrent inserts, edits and removals are
      // included before the client publishes its staged copy.
      const end = (await head(user)).seq;
      hasMore = end !== cursor.base;
      cursor = { mode: "feed", after: cursor.base, upper: hasMore ? end : undefined,
        until: hasMore ? cursor.until : undefined };
    }
  } else {
    let upper = cursor.upper ?? initialHead.seq;
    if (BigInt(upper) < BigInt(cursor.after) || BigInt(upper) > BigInt(initialHead.seq)) {
      throw new ResetDesktopCursor();
    }
    if (upper !== cursor.after) {
      const groups = await changesAfter(user, cursor.after, upper);
      if (!groups[0] || BigInt(groups[0].seq) !== BigInt(cursor.after) + BigInt(1)) {
        // The retention job may have moved the floor after our initial read.
        // Never skip missing journal entries.
        throw new ResetDesktopCursor();
      }
      // One latest projection per entity per response; the cursor advances
      // through only the ordered entries represented by this response.
      for (const group of groups.slice(0, groupLimit)) {
        const key = JSON.stringify([group.kind, group.key, group.revision]);
        if (group.revision !== group.seq || seen.has(key)) {
          // A normal delta can deliver the newer revision next time. During
          // bootstrap, keep staging until replacements for skipped entries
          // (including revocations) have actually been processed.
          if (cursor.until !== undefined && BigInt(group.revision) > BigInt(upper)) {
            upper = group.revision;
          }
          cursor = { ...cursor, after: group.seq, part: undefined };
          continue;
        }
        const offset: number = cursor.part?.revision === group.revision ? cursor.part.offset : 0;
        const { batch, total, until } = await projection(scope, group, offset, load);
        if (!append(batch)) break;
        seen.add(key);
        if (offset + 1 < total) {
          cursor = { ...cursor, upper, part: { offset: offset + 1, revision: group.revision, until } };
          break;
        }
        cursor = { ...cursor, after: group.seq, part: undefined };
      }
    }
    hasMore = cursor.after !== upper;
    if (!hasMore) cursor = { mode: "feed", after: upper };
    else cursor = { ...cursor, upper };
  }
  const complete = cursor.until === undefined;
  const coverage = catalog !== undefined && cursor.mode === "feed" && complete &&
    !cursor.part && BigInt(cursor.after) >= BigInt(catalog) ? "complete" : "partial";
  if (catalog !== undefined) cursor = { ...cursor, catalog };
  return {
    schemaVersion: 1, protocolVersion: 2, accountId: user,
    coverage, undownloadableFiles: 0,
    cursor: encodeCursor(scope, cursor, secret), hasMore,
    snapshotComplete: complete, ...response,
  } as const;
}
