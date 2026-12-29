import { createHash } from "node:crypto";
import { z } from "zod";

export type BlobRef = { id: string; revision: string; size: number; digest: string };
export type Stamp = { kind: string; id: string; revision: string };
export type SyncRecord = Stamp & {
  payload: Record<string, unknown>;
  title: string;
  text: string;
  blobs: BlobRef[];
};
export type Removal = { kind: string; id: string; revoked: boolean };

export const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

export function record(
  kind: string, id: string, payload: SyncRecord["payload"], title: string,
  text = "", blobs: BlobRef[] = [], revision?: string,
): SyncRecord {
  return { kind, id, revision: revision ?? sha256(JSON.stringify([payload, title, text, blobs])), payload, title, text, blobs };
}

const key = ({ kind, id }: Pick<Stamp, "kind" | "id">) => JSON.stringify([kind, id]);

/** Reconcile against exactly what the client saw, not against a wall-clock cutoff. */
export function pageDelta(
  previous: Stamp[],
  records: SyncRecord[],
  unavailable = new Set<string>(),
  limit = 64,
  byteLimit = 1024 * 1024,
) {
  const checkpoint = new Map(previous.map(stamp => [key(stamp), stamp]));
  const present = new Map(records.map(row => [key(row), row]));
  const removed: Removal[] = [];
  const changes: SyncRecord[] = [];
  let bytes = 0;
  let hasMore = false;
  // When absence could be loss of access, don't distinguish it from deletion.
  const revokeOnAbsence = new Set(["project", "chat", "chat-message"]);
  const includes = (item: Removal | SyncRecord) => {
    const size = Buffer.byteLength(JSON.stringify(item));
    if (changes.length + removed.length >= limit ||
        (bytes > 0 && bytes + size > byteLimit)) {
      hasMore = true;
      return false;
    }
    bytes += size;
    return true;
  };
  for (const [k, old] of checkpoint) {
    if (present.has(k) || unavailable.has(old.kind)) continue;
    const removal = { kind: old.kind, id: old.id, revoked: revokeOnAbsence.has(old.kind) };
    if (!includes(removal)) break;
    removed.push(removal);
    checkpoint.delete(k);
  }
  if (!hasMore) for (const [k, current] of present) {
    const { kind, id, revision } = current;
    if (checkpoint.get(k)?.revision === revision) continue;
    if (!includes(current)) break;
    changes.push(current);
    checkpoint.set(k, { kind, id, revision });
  }
  return { changes, removed, hasMore, checkpoint: [...checkpoint.values()] };
}

const operation = z.object({
  mutationId: z.uuid(),
  kind: z.string().min(1).max(64),
  id: z.string().min(1).max(1024).refine(id => !id.includes("\0")),
  baseRevision: z.string().min(1).max(256).nullish(),
  payload: z.record(z.string(), z.unknown()).nullish(),
  delete: z.boolean().default(false),
});

export const mutationBatch = z.object({ operations: z.array(operation).min(1).max(32) });
export type Operation = z.infer<typeof operation>;
export type Outcome = {
  mutationId: string;
  status: "applied" | "conflict" | "revoked";
  record?: SyncRecord;
};
