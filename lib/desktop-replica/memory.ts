import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { encryptUserField, getOrCreateUserDataKey } from "@/lib/crypto/user-envelope";
import { changeFacts, type FactOp } from "@/lib/memory/facts";
import { MemoryInputError, type MemoryEntry } from "@/lib/memory/file-document";
import { loadProfileFacts, memoryScopeKey, memoryScopeValue, PROFILE_NAMESPACE } from "@/lib/memory/profile-document";
import type { DesktopRecord, Scope } from "./source";

const numeric = /^(0|[1-9]\d{0,9})$/;
const uuid = z.uuid();
const target = z.object({
  mutationId: uuid, kind: z.literal("memory"),
  id: z.string().refine(id => numeric.test(id) || uuid.safeParse(id).success),
  baseRevision: z.string().regex(/^[1-9]\d{0,9}$/).nullable(),
});
const operation = z.discriminatedUnion("delete", [
  target.extend({ delete: z.literal(true) }),
  target.extend({ delete: z.literal(false), payload: z.object({ content: z.string().min(1).max(2048) }) }),
]);
export const desktopOperations = z.object({
  operations: z.array(operation).min(1).max(16).refine(rows =>
    new Set(rows.map(row => row.mutationId.toLowerCase())).size === rows.length),
});
type Operation = z.infer<typeof operation>;
type Outcome = { mutationId: string; status: "applied" | "conflict"; message?: string;
  record?: DesktopRecord | { kind: "memory"; id: string; revision: string; deleted: true } };
type Receipt = { record_id: string; fact_index: number; revision: string; deleted: boolean };

function scopeKey(scope: Scope) {
  const value = memoryScopeValue(scope.authMode, scope.accountId);
  if (!value || scope.authMode === "local-dev") throw new Error("Missing account memory scope.");
  return memoryScopeKey(PROFILE_NAMESPACE, value);
}

function record(id: string, entry: MemoryEntry): DesktopRecord {
  return { kind: "memory", id, revision: String(entry.revision ?? 1), text: entry.text,
    payload: { id, content: entry.text, source: entry.source, projectId: entry.projectId, pinned: entry.pinned } };
}

export async function desktopMemoryRecords(scope: Scope): Promise<DesktopRecord[]> {
  const key = scopeKey(scope);
  // Facts first: a newly visible fact's alias was committed in the same statement.
  const { entries } = await loadProfileFacts(scope.authMode, scope.accountId);
  const { rows } = await db.execute<{ fact_index: number; record_id: string }>(sql`
    SELECT fact_index, record_id::text FROM desktop_replica_memory_alias
    WHERE user_id = ${scope.accountId} AND scope_key = ${key}`);
  const aliases = new Map(rows.map(row => [row.fact_index, row.record_id]));
  return entries.map(entry => record(aliases.get(entry.index) ?? String(entry.index), entry));
}

export async function applyDesktopMemory(scope: Scope, op: Operation): Promise<Outcome> {
  const { accountId } = scope;
  const key = scopeKey(scope);
  const id = op.id.toLowerCase();
  const mutationId = op.mutationId.toLowerCase();
  const conflict = (entry?: MemoryEntry, message?: string): Outcome =>
    ({ mutationId, status: "conflict", record: entry && record(id, entry), message });
  const deleted = (revision: string): Outcome =>
    ({ mutationId, status: "applied", record: { kind: "memory", id, revision, deleted: true } });
  const missing = (revision: string): Outcome => ({ mutationId, status: "conflict",
    record: { kind: "memory", id, revision, deleted: true } });
  const applied = (entry: MemoryEntry): Outcome => ({ mutationId, status: "applied", record: record(id, entry) });
  const readReceipt = async () => (await db.execute<Receipt>(sql`
    SELECT record_id, fact_index, revision, deleted FROM desktop_replica_memory_receipt
    WHERE user_id = ${accountId} AND scope_key = ${key} AND mutation_id = ${mutationId}::uuid`)).rows[0];
  for (let attempt = 0; attempt < 8; attempt++) {
    const receipt = await readReceipt();
    const before = await loadProfileFacts(scope.authMode, accountId);
    if (receipt) {
      if (receipt.record_id !== id || receipt.deleted !== op.delete) return conflict();
      const current = before.entries.find(fact => fact.index === receipt.fact_index);
      if (receipt.deleted) return deleted(receipt.revision);
      if (!current) return missing(String(Number(receipt.revision) + 1));
      if (String(current.revision ?? 1) !== receipt.revision) return conflict(current);
      return applied(current);
    }

    const numericId = numeric.test(id);
    const aliases = (await db.execute<{ fact_index: number }>(sql`
      SELECT fact_index FROM desktop_replica_memory_alias WHERE user_id = ${accountId} AND scope_key = ${key}
        AND ${numericId ? sql`fact_index = ${Number(id)}::bigint` : sql`record_id = ${id}::uuid`}`)).rows;
    if (numericId && aliases.length) return conflict();
    const index = numericId ? Number(id) : aliases[0]?.fact_index;
    const current = before.entries.find(fact => fact.index === index);
    const isNew = !numericId && index === undefined && op.baseRevision === null && !op.delete;
    if (!isNew && (!current || String(current.revision ?? 1) !== op.baseRevision)) {
      if (await readReceipt()) continue;
      if (!current && op.baseRevision !== null) {
        const revision = String(Number(op.baseRevision) + 1);
        return op.delete ? deleted(revision) : missing(revision);
      }
      return conflict(current);
    }

    const edit: FactOp = isNew && !op.delete ? { type: "add", text: op.payload.content }
      : op.delete ? { type: "remove", index: current!.index }
      : { type: "update", index: current!.index, text: op.payload.content };
    let change: ReturnType<typeof changeFacts>;
    try { change = changeFacts(before, edit); }
    catch (error) {
      if (error instanceof MemoryInputError) return conflict(current, error.message);
      throw error;
    }
    const { entry, state } = change;
    if (isNew && (state === before || !entry)) return conflict(undefined, "This memory is already saved.");
    if (before.version === undefined || (!op.delete && !entry)) throw new Error("Missing encrypted memory version.");
    const revision = String(op.delete ? (current!.revision ?? 1) + 1 : entry!.revision ?? 1);
    const factIndex = entry?.index ?? current!.index;
    const changed = state !== before;
    const dek = changed && entry ? await getOrCreateUserDataKey(accountId) : null;
    if (changed && entry && !dek) throw new Error("Encrypted memory is not configured.");
    const ciphertext = changed && entry ? encryptUserField(JSON.stringify({ key, entry }), dek) : null;
    const factChange = !changed ? sql`SELECT scope_key FROM acquired`
      : entry ? sql`
        INSERT INTO memory_fact (scope_key, fact_index, ciphertext)
        SELECT scope_key, ${factIndex}, ${ciphertext} FROM acquired
        ON CONFLICT (scope_key, fact_index) DO UPDATE SET ciphertext = excluded.ciphertext`
      : sql`DELETE FROM memory_fact WHERE scope_key IN (SELECT scope_key FROM acquired) AND fact_index = ${factIndex}`;
    const alias = isNew ? sql`
      INSERT INTO desktop_replica_memory_alias (user_id, scope_key, record_id, fact_index)
      SELECT ${accountId}, scope_key, ${id}::uuid, ${factIndex} FROM acquired`
      : sql`SELECT scope_key FROM acquired`;
    try {
      const result = await db.execute(sql`
        WITH acquired AS (
          UPDATE memory_scope SET version = version + 1, last_index = ${state.lastAllocatedIndex},
            history_since = ${state.historySince?.toISOString() ?? null},
            excluded_chats = array(SELECT jsonb_array_elements_text(${JSON.stringify(state.excludedChats)}::jsonb)),
            forgotten_turns = array(SELECT jsonb_array_elements_text(${JSON.stringify(state.forgottenTurns ?? [])}::jsonb))
          WHERE user_id = ${accountId} AND scope_key = ${key} AND version = ${before.version}
          RETURNING scope_key
        ), changed AS (${factChange}), aliased AS (${alias})
        INSERT INTO desktop_replica_memory_receipt (user_id, scope_key, mutation_id, record_id, fact_index, revision, deleted)
        SELECT ${accountId}, scope_key, ${mutationId}::uuid, ${id}, ${factIndex}, ${revision}, ${op.delete}
        FROM acquired RETURNING mutation_id`);
      if (result.rows.length) return op.delete ? deleted(revision) : applied(entry!);
    } catch (error) {
      // The duplicate receipt rolls back the entire statement. Replay the winner.
      if (!await readReceipt()) throw error;
    }
  }
  throw new Error("Memory changed repeatedly; retry the same mutation.");
}
