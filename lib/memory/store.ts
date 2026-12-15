import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import {
  decryptUserField, encryptUserField, getOrCreateUserDataKey, getUserDataKeyIfPresent,
  isEncryptedUserField,
} from "@/lib/crypto/user-envelope";
import { changeFacts, MemoryConflict, type FactOp, type FactState } from "./facts.ts";
import type { MemoryEntry, MemoryFile } from "./file-document.ts";

type Partition = { userId: string; key: string };
type Stored = FactState & { version: number };
type Legacy = { file: MemoryFile; version: string | null };

function seal(key: string, entry: MemoryEntry, dek: Buffer | null) {
  if (!dek) throw new Error("Memory encryption is not configured.");
  return encryptUserField(JSON.stringify({ key, entry }), dek);
}

function open(key: string, index: number, value: string, dek: Buffer | null) {
  if (!dek || !isEncryptedUserField(value)) throw new Error("Cannot decrypt memory.");
  const decoded = JSON.parse(decryptUserField(value, dek)) as { key: string; entry: MemoryEntry };
  if (decoded.key !== key || decoded.entry.index !== index) throw new Error("Invalid memory partition.");
  return decoded.entry;
}

async function read({ userId, key }: Partition): Promise<Stored | null> {
  // One statement returns a consistent revision and all its facts on neon-http.
  const result = await db.execute(sql`
    select s.version, s.last_index, s.history_enabled, s.history_since, s.excluded_chats, s.forgotten_turns,
      (select json_agg(json_build_array(f.fact_index, f.ciphertext) order by f.fact_index)
        from memory_fact f where f.scope_key = s.scope_key) as facts
    from memory_scope s where s.user_id = ${userId} and s.scope_key = ${key}`);
  const row = result.rows[0];
  if (!row) return null;
  const facts = (row.facts ?? []) as [number, string][];
  const dek = facts.length ? await getUserDataKeyIfPresent(userId) : null;
  return {
    version: Number(row.version), lastAllocatedIndex: Number(row.last_index),
    historyEnabled: row.history_enabled === true,
    historySince: row.history_since ? new Date(String(row.history_since)) : null,
    excludedChats: row.excluded_chats as string[],
    forgottenTurns: row.forgotten_turns as string[],
    entries: facts.map(([index, value]) => open(key, index, value, dek)),
  };
}

export async function loadStore(partition: Partition, legacy: () => Promise<Legacy>): Promise<Stored> {
  const existing = await read(partition);
  if (existing) return existing;
  const { userId, key } = partition;
  const { file, version } = await legacy();
  const dek = file.entries.length ? await getOrCreateUserDataKey(userId) : null;
  const facts = file.entries.map(entry => {
    const ciphertext = seal(key, { ...entry, pinned: true, revision: 1, source: "legacy" }, dek);
    if (open(key, entry.index, ciphertext, dek).text !== entry.text) throw new Error("Migration verification failed.");
    return { idx: entry.index, ciphertext };
  });
  // Publish the verified facts and marker together. A concurrent migration
  // can only win the entire scope, never merge an old file into a newer one.
  const created = await db.execute(sql`
    with acquired as (
      insert into memory_scope(scope_key, user_id, last_index, legacy_version)
      values (${key}, ${userId}, ${file.lastAllocatedIndex}, ${version})
      on conflict do nothing returning scope_key
    ), imported as (
      insert into memory_fact(scope_key, fact_index, ciphertext)
      select scope_key, idx, ciphertext from acquired cross join
        jsonb_to_recordset(${JSON.stringify(facts)}::jsonb) as f(idx integer, ciphertext text)
      returning fact_index
    ) select (select count(*) from imported)::int as total from acquired`);
  if (created.rows.length && Number(created.rows[0].total) !== facts.length) throw new Error("Incomplete migration.");
  const current = await read(partition);
  if (!current) throw new MemoryConflict();
  return current;
}

export async function writeStore(partition: Partition, legacy: () => Promise<Legacy>, op: FactOp) {
  const { key, userId } = partition;
  for (let attempt = 0; attempt < 8; attempt++) {
    const before = await loadStore(partition, legacy);
    const change = changeFacts(before, op);
    const { state, entry } = change;
    if (state === before) return change;
    const ciphertext = entry ? seal(key, entry, await getOrCreateUserDataKey(userId)) : null;
    // Compare-and-swap protects both deduplication and permanent allocation.
    // Only the changed record is encrypted/written, never the entire collection.
    const mutation = entry ? sql`
      insert into memory_fact(scope_key, fact_index, ciphertext)
      select scope_key, ${entry.index}, ${ciphertext} from acquired
      on conflict (scope_key, fact_index) do update set ciphertext = excluded.ciphertext`
      : sql`delete from memory_fact where scope_key in (select scope_key from acquired)
           and ${op.type === "clear" ? sql`true` : op.type === "remove" ? sql`fact_index = ${op.index}` : sql`false`}`;
    const result = await db.execute(sql`
      with acquired as (
        update memory_scope set version = version + 1, last_index = ${state.lastAllocatedIndex},
          history_enabled = ${state.historyEnabled}, history_since = ${state.historySince?.toISOString() ?? null},
          excluded_chats = array(select jsonb_array_elements_text(${JSON.stringify(state.excludedChats)}::jsonb)),
          forgotten_turns = array(select jsonb_array_elements_text(${JSON.stringify(state.forgottenTurns ?? [])}::jsonb))
        where user_id = ${userId} and scope_key = ${key} and version = ${before.version}
        returning scope_key
      ), changed as (${mutation})
      select scope_key from acquired`);
    if (result.rows.length) return { ...change, state: { ...state, version: before.version + 1 } };
  }
  throw new MemoryConflict();
}
