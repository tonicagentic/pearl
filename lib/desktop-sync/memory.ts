import { sql } from "drizzle-orm";
import { z } from "zod";
import { encryptUserField, getOrCreateUserDataKey } from "@/lib/crypto/user-envelope";
import { db } from "@/lib/db/client";
import { changeFacts, type FactState } from "@/lib/memory/facts";
import { MemoryInputError, type MemoryEntry } from "@/lib/memory/file-document";
import { loadProfileFacts, memoryScopeKey, memoryScopeValue, PROFILE_NAMESPACE } from "@/lib/memory/profile-document";
import { record, sha256, type Operation, type Outcome } from "./protocol";

type Scope = { accountId: string; authMode: "email" | "vercel" };
type Loaded = { key: string; state: FactState; entries: Map<string, MemoryEntry> };

async function load({ accountId, authMode }: Scope): Promise<Loaded> {
  const value = memoryScopeValue(authMode, accountId);
  if (!value) throw new Error("Missing memory scope.");
  const key = memoryScopeKey(PROFILE_NAMESPACE, value);
  // Read facts first. A concurrent desktop create may already publish a new
  // mapping by the second read, but cannot remap any index in these facts.
  const state = await loadProfileFacts(authMode, accountId, key);
  const aliases = await db.execute<{ fact_index: number; record_id: string }>(sql`
    select alias.fact_index, alias.record_id from pearl_desktop_sync_memory_id alias
    join memory_scope s using (scope_key) where s.user_id = ${accountId} and s.scope_key = ${key}`);
  const byIndex = new Map(aliases.rows.map(row => [row.fact_index, row.record_id]));
  const entries = new Map(state.entries.map(entry => [byIndex.get(entry.index) ?? String(entry.index), entry]));
  return { key, state, entries };
}

function fact(id: string, entry: MemoryEntry) {
  return record("memory", id, {
    index: entry.index,
    text: entry.text,
    pinned: entry.pinned ?? false,
    projectId: entry.projectId ?? null,
    observedAt: entry.observedAt ?? null,
    confirmedAt: entry.confirmedAt ?? null,
    expiresAt: entry.expiresAt ?? null,
  }, "Memory", entry.text, [], String(entry.revision ?? 0));
}

export async function listMemory(scope: Scope) {
  const { entries } = await load(scope);
  return [...entries].map(([id, entry]) => fact(id, entry));
}

const uuid = z.uuid();
const payload = z.object({ text: z.string().max(4096).optional(), pinned: z.boolean().optional() });

type Decision = {
  status: Outcome["status"];
  state?: FactState;
  entry?: MemoryEntry;
  visible?: MemoryEntry;
  create?: boolean;
};

function decide(operation: Operation, before: Loaded): Decision {
  const old = before.entries.get(operation.id);
  const stale = { status: "conflict", visible: old } as const;
  const expected = operation.baseRevision ?? null;
  if (old && expected !== String(old.revision ?? 0)) return stale;
  if (!old && (expected !== null || operation.delete)) return { status: "revoked" };
  const input = payload.safeParse(operation.payload);
  try {
    if (operation.delete && old) {
      return {
        status: "applied",
        state: changeFacts(before.state, { type: "remove", index: old.index, expectedRevision: old.revision }).state,
      };
    }
    if (!input.success || (input.data.text === undefined && input.data.pinned === undefined)) return stale;
    if (!old) {
      if (!input.data.text || !uuid.safeParse(operation.id).success) return stale;
      const { state, entry } = changeFacts(before.state, {
        type: "add", text: input.data.text, pinned: input.data.pinned,
      });
      if (state === before.state || !entry) return stale; // Do not alias a pre-existing duplicate.
      return { status: "applied", state, entry, visible: entry, create: true };
    }
    let state = before.state;
    let current = old;
    if (input.data.text !== undefined) {
      const edit = changeFacts(state, { type: "update", index: old.index, text: input.data.text, expectedRevision: old.revision });
      state = edit.state;
      current = edit.entry ?? current;
    }
    if (input.data.pinned !== undefined) {
      const edit = changeFacts(state, { type: "pin", index: old.index, pinned: input.data.pinned, expectedRevision: current.revision });
      state = edit.state;
      current = edit.entry ?? current;
    }
    return {
      status: "applied", state: state === before.state ? undefined : state,
      entry: current, visible: current,
    };
  } catch (error) {
    if (error instanceof MemoryInputError) return stale;
    throw error;
  }
}

type Receipt = { fingerprint: string; status: Outcome["status"]; record_revision: string | null };

export class MutationIDReused extends Error {}

export async function mutate(scope: Scope, operation: Operation): Promise<Outcome> {
  const { accountId } = scope;
  const { mutationId } = operation;
  // Fingerprint only the supported fields, in canonical order. Never store
  // the operation body or decrypted memory in the receipt.
  const data = payload.safeParse(operation.payload);
  const fingerprint = sha256(JSON.stringify([
    operation.kind, operation.id, operation.baseRevision ?? null, operation.delete,
    data.success ? [data.data.text, data.data.pinned] : operation.payload ?? null,
  ]));
  const readReceipt = async () => (await db.execute<Receipt>(sql`
    select fingerprint, status, record_revision from pearl_desktop_sync_mutation
    where user_id = ${accountId} and mutation_id = ${mutationId}::uuid`)).rows[0];
  const outcome = async (receipt: Receipt): Promise<Outcome> => {
    if (receipt.fingerprint !== fingerprint) throw new MutationIDReused();
    const result: Outcome = { mutationId, status: receipt.status };
    if (receipt.record_revision !== null && operation.kind === "memory") {
      const current = (await load(scope)).entries.get(operation.id);
      if (current && String(current.revision ?? 0) === receipt.record_revision) result.record = fact(operation.id, current);
    }
    return result;
  };
  for (let attempt = 0; attempt < 8; attempt++) {
    const receipt = await readReceipt();
    if (receipt) return outcome(receipt);
    const before = operation.kind === "memory" ? await load(scope) : null;
    const decision: Decision = before ? decide(operation, before) : { status: "conflict" };
    const recordRevision = decision.visible ? String(decision.visible.revision ?? 0) : null;
    const insertReceipt = sql`
      insert into pearl_desktop_sync_mutation (user_id, mutation_id, fingerprint, status, record_revision)
      select ${accountId}, ${mutationId}::uuid, ${fingerprint}, ${decision.status}, ${recordRevision}`;
    const { state, entry } = decision;
    try {
      if (!state || !before) {
        await db.execute(insertReceipt);
      } else {
        const dek = entry ? await getOrCreateUserDataKey(accountId) : null;
        if (entry && !dek) throw new Error("Memory encryption is not configured.");
        const ciphertext = entry && dek ? encryptUserField(JSON.stringify({ key: before.key, entry }), dek) : null;
        const edit = entry ? sql`
          insert into memory_fact(scope_key, fact_index, ciphertext)
          select scope_key, ${entry.index}, ${ciphertext} from acquired
          on conflict (scope_key, fact_index) do update set ciphertext = excluded.ciphertext`
          : sql`delete from memory_fact where scope_key in (select scope_key from acquired)
            and fact_index = ${before.entries.get(operation.id)!.index}`;
        const alias = decision.create && entry ? sql`
          , alias as (
            insert into pearl_desktop_sync_memory_id (scope_key, record_id, fact_index)
            select scope_key, ${operation.id}, ${entry.index} from acquired
          )` : sql``;
        // Same encrypted envelope and scope version CAS as memory/store.ts.
        // A duplicate receipt aborts the entire write on Neon HTTP.
        const committed = await db.execute(sql`
          with acquired as (
            update memory_scope set version = version + 1, last_index = ${state.lastAllocatedIndex},
              history_since = ${state.historySince?.toISOString() ?? null},
              excluded_chats = array(select jsonb_array_elements_text(${JSON.stringify(state.excludedChats)}::jsonb)),
              forgotten_turns = array(select jsonb_array_elements_text(${JSON.stringify(state.forgottenTurns ?? [])}::jsonb))
            where user_id = ${accountId} and scope_key = ${before.key} and version = ${before.state.version}
              ${decision.create ? sql`and not exists (select 1 from pearl_desktop_sync_memory_id
                where scope_key = ${before.key} and record_id = ${operation.id})` : sql``}
            returning scope_key
          ), changed as (${edit}) ${alias}
          ${insertReceipt} from acquired returning mutation_id`);
        if (!committed.rows.length) continue;
      }
    } catch (error) {
      const winner = await readReceipt();
      if (winner) return outcome(winner);
      throw error;
    }
    return outcome({ fingerprint, status: decision.status, record_revision: recordRevision });
  }
  throw new Error("Memory changed repeatedly.");
}
