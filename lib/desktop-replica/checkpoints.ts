import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import type { BlobCheckpoint, DesktopRecord } from "./source";

type Version = Pick<DesktopRecord, "kind" | "id" | "revision">;
type Removal = Version & { revoked: boolean };
type Checkpoint = { records: Version[]; changes: Version[]; removed: Removal[]; incremental: boolean; blobs: BlobCheckpoint[] };
const pageSize = 24;
const pageBytes = 2 * 1024 * 1024;
const cursorPattern = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.(done|[1-9]\d{0,6})$/;
const key = (row: Version) => JSON.stringify([row.kind, row.id]);
const removal = (row: Version): Removal => ({ ...row, revoked: row.kind !== "memory" });

export class ResetDesktopCursor extends Error {}

export async function desktopPage(
  accountId: string, cursor: string | null,
  load: (knownBlobs: ReadonlyMap<string, BlobCheckpoint>, remember: (checkpoint: BlobCheckpoint) => void) => Promise<DesktopRecord[]>,
) {
  const parsed = cursor ? cursorPattern.exec(cursor) : null;
  if (cursor && !parsed) throw new ResetDesktopCursor();
  const prior = parsed ? (await db.execute<{ contents: Checkpoint }>(sql`
    SELECT contents FROM desktop_replica_checkpoint
    WHERE id = ${parsed[1]}::uuid AND user_id = ${accountId} AND expires_at > NOW()
  `)).rows[0]?.contents : null;
  if (parsed && !prior) throw new ResetDesktopCursor();
  const knownBlobs = new Map(prior?.blobs?.map(blob => [blob.entry.id, blob]));
  const blobs: BlobCheckpoint[] = [];
  const records = await load(knownBlobs, blob => blobs.push(blob));
  const undownloadableFiles = records.filter(record =>
    (record.kind === "file" || record.kind === "attachment") && !record.blobs?.length).length;
  const coverage = { coverage: "partial", undownloadableFiles } as const;
  const current = new Map(records.map(row => [key(row), row]));
  if (current.size !== records.length) throw new Error("Duplicate desktop record");
  const readVersions = records.map(({ kind, id, revision }) => ({ kind, id, revision }));
  let state: Checkpoint;
  let checkpoint: string;
  let offset = 0;
  const continuing = Boolean(parsed && prior && parsed[2] !== "done");
  if (continuing && parsed && prior) {
    state = prior;
    checkpoint = parsed[1]!;
    offset = Number(parsed[2]);
    // Keep the original cursor offsets while serving current authorized data.
    // A follow-up delta from this checkpoint's original revisions catches
    // changes to earlier pages without restarting an active account's snapshot.
  } else {
    const previous = new Map(prior?.records.map(row => [key(row), row.revision]));
    const changes = readVersions.filter(row => previous.get(key(row)) !== row.revision);
    // These sources are owner-scoped. Treat a disappearance as withdrawal
    // even if the server doesn't distinguish delete from transfer of ownership.
    const removed = prior?.records.filter(row => !current.has(key(row))).map(removal) ?? [];
    if (parsed && !changes.length && !removed.length) {
      await db.execute(sql`UPDATE desktop_replica_checkpoint SET expires_at = NOW() + INTERVAL '30 days'
        WHERE id = ${parsed[1]}::uuid AND user_id = ${accountId}`);
      return { schemaVersion: 1, accountId, ...coverage, cursor: cursor!, hasMore: false,
        snapshotComplete: true, changes: [], removed: [] };
    }
    state = { records: readVersions, changes, removed, incremental: Boolean(prior), blobs };
    checkpoint = randomUUID();
    await db.execute(sql`
      WITH expired AS (DELETE FROM desktop_replica_checkpoint WHERE user_id = ${accountId} AND expires_at <= NOW())
      INSERT INTO desktop_replica_checkpoint (id, user_id, contents)
      VALUES (${checkpoint}::uuid, ${accountId}, ${JSON.stringify(state)}::jsonb)`);
  }
  const all: (Removal | Version)[] = [...state.removed, ...state.changes];
  if (offset >= all.length && offset !== 0) throw new ResetDesktopCursor();
  const changes: DesktopRecord[] = [];
  const removed: Removal[] = [];
  const start = offset;
  let bytes = 0;
  for (; offset < all.length && offset - start < pageSize; offset++) {
    const row = all[offset]!;
    if ("revoked" in row && typeof row.revoked === "boolean") {
      // If the item became accessible again before this page, defer the
      // restored copy to the next delta; don't erase it as a revoked item.
      if (!current.has(key(row))) removed.push(removal(row));
    } else {
      const record = current.get(key(row));
      if (!record) { removed.push(removal(row)); continue; }
      const size = Buffer.byteLength(JSON.stringify(record));
      if (changes.length && bytes + size > pageBytes) break;
      changes.push(record);
      bytes += size;
    }
  }
  const hasMore = offset < all.length;
  // Incremental paging is incremental even while more deltas are pending.
  // Initial paging remains in snapshot mode until its final publication.
  return { schemaVersion: 1, accountId, ...coverage,
    cursor: `${checkpoint}.${hasMore ? offset : "done"}`, hasMore,
    snapshotComplete: !hasMore || state.incremental, changes, removed };
}
