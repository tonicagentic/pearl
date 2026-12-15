import { createHash, createHmac, randomUUID } from "node:crypto";
import { z } from "zod";

import { decryptUserField, encryptUserField, isEncryptedUserField } from "@/lib/crypto/user-envelope-core";
import { normalizeMemoryText, type MemoryEntry, type MemoryOp } from "@/lib/memory/file-document";
import {
  CHUNK_SIZE, fields, validateItem,
  type ImportItem, type ImportProgress, type ProfileChange,
} from "@/lib/memory/import-review";
import type { ProfileFormInput } from "@/lib/profile/validation";

type Added = { type: "memory"; index: number; revision: number; digest: string };
type Batch = { id: string; changes: (Added | ProfileChange)[] };
type Store = {
  profile(): Promise<ProfileFormInput | null>;
  patch(input: ProfileFormInput, expected: ProfileFormInput): Promise<ProfileFormInput>;
  list(): Promise<{ entries: readonly MemoryEntry[] }>;
  mutate(op: Extract<MemoryOp, { type: "add" | "remove" }>): Promise<{
    entries: readonly MemoryEntry[];
    entry?: MemoryEntry;
  }>;
};

// No server-side staging of candidates. The browser holds only an opaque,
// account-bound undo receipt; it can't supply an index or invent prior values.
export function importKey(secret: string, userId: string) {
  return createHmac("sha256", secret).update(`memory-import:v1\0${userId}`).digest();
}

function seal(batch: Batch, key: Buffer) {
  return encryptUserField(JSON.stringify(batch), key);
}

export function startImport(key: Buffer) {
  return seal({ id: randomUUID(), changes: [] }, key);
}

const receipt = z.string().max(256_000).refine(isEncryptedUserField);
const itemSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("memory"), text: z.string(), pinned: z.boolean() }),
  z.strictObject({
    type: z.literal("profile"), field: z.enum(fields), approved: z.literal(true),
    before: z.string().max(2000).nullable(), after: z.string().max(2000),
  }),
]);
const requestSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("apply"), receipt, items: z.array(itemSchema).min(1).max(CHUNK_SIZE) }),
  z.strictObject({ op: z.literal("undo"), receipt }),
]);

async function apply(item: ImportItem, batch: Batch, store: Store) {
  if (item.type === "profile") {
    const { field, before, after } = item;
    if (batch.changes.some((c) => c.type === "profile" && c.field === field)) return false;
    if (((await store.profile())?.[field] ?? null) !== before) return false;
    await store.patch({ [field]: after }, { [field]: before });
    batch.changes.push(item);
    return true;
  }

  const source = `import:${batch.id}`;
  const text = normalizeMemoryText(item.text);
  // Do not re-create a previously acknowledged item after a correction or deletion.
  const digest = createHash("sha256").update(text).digest("base64url");
  if (batch.changes.some((c) => c.type === "memory" && c.digest === digest)) return false;
  // The store compares equivalent claims atomically with the insert.
  const snapshot = await store.mutate({ type: "add", text, pinned: item.pinned, source });
  const entry = snapshot.entry ?? snapshot.entries.find((e) => !e.projectId && e.text === text);
  // A lost response can be retried with the previous receipt. Recover only
  // an untouched insert from this exact batch, never a duplicate or later edit.
  if (entry?.source !== source || entry.revision !== 1 ||
      batch.changes.some((c) => c.type === "memory" && c.index === entry.index)) return false;
  batch.changes.push({ type: "memory", index: entry.index, revision: entry.revision, digest });
  return true;
}

async function undo(change: Added | ProfileChange, batch: Batch, store: Store) {
  if (change.type === "profile") {
    const { field, before, after } = change;
    if ((await store.profile())?.[field] !== after) return false;
    await store.patch({ [field]: before }, { [field]: after });
    return true;
  }
  const expectedSource = `import:${batch.id}`;
  const { index, revision } = change;
  const entry = (await store.list()).entries.find((e) => e.index === index);
  if (entry?.source !== expectedSource || entry.revision !== revision) return false;
  await store.mutate({ type: "remove", index, expectedSource, expectedRevision: revision });
  return true;
}

export async function runImport(input: unknown, key: Buffer, store: Store): Promise<ImportProgress> {
  const request = requestSchema.parse(input);
  const batch: Batch = JSON.parse(decryptUserField(request.receipt, key));
  if (request.op === "apply") {
    for (const item of request.items) validateItem(item);
  }
  let processed = 0;
  let skipped = 0;
  let failed = false;
  try {
    if (request.op === "apply") {
      for (const item of request.items) {
        if (!await apply(item, batch, store)) skipped++;
        processed++;
      }
    } else {
      while (batch.changes.length && processed < CHUNK_SIZE) {
        if (!await undo(batch.changes[batch.changes.length - 1], batch, store)) skipped++;
        batch.changes.pop();
        processed++;
      }
    }
  } catch {
    // A conflict or storage failure must not lose the successful prefix.
    // Leave the failed item pending so retry rechecks its preconditions.
    failed = true;
  }
  return { receipt: seal(batch, key), count: batch.changes.length, processed, skipped, failed };
}
