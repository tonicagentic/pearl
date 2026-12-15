import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { randomBytes } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import { changeFacts, MemoryConflict, type FactState } from "../lib/memory/facts.ts";

const initial: FactState = {
  lastAllocatedIndex: -1, entries: [], historyEnabled: true, historySince: null, excludedChats: [],
};

test("retries, independent reinforcement, project exceptions and corrections", () => {
  const op = { type: "add", text: "I prefer short replies", subject: "replies",
    evidence: { chatId: "original", turnId: "one" } } as const;
  const first = changeFacts(initial, op).state;
  assert.equal(changeFacts(first, op).state, first);
  const again = changeFacts(first, { ...op, text: "User prefers short replies.",
    evidence: { chatId: "other", turnId: "two" } }).state;
  assert.equal(again.entries[0].evidence?.length, 2);
  assert.throws(() => changeFacts(again, { ...op, text: "I prefer long replies" }), /correct/);
  const project = changeFacts(again, { ...op, text: "I prefer long replies", projectId: "p" }).state;
  assert.equal(project.entries.length, 2);
  assert.throws(() => changeFacts(project, { type: "remove", index: 0, expectedRevision: 1 }), MemoryConflict);
  const corrected = changeFacts(project, { type: "update", index: 0, text: "I prefer longer replies" }).state;
  assert.equal(corrected.entries[0].supersedesRevision, 2);
  assert.deepEqual(corrected.excludedChats, ["original", "other"]);
  assert.equal(changeFacts(corrected, { type: "clear" }).state.lastAllocatedIndex, 1);
  for (const text of ["My birthday is June 4", "My name is Riley", "My password is private"]) {
    assert.throws(() => changeFacts(initial, { type: "add", text }));
  }
});

// Explicit opt-in: one connection, private schema, all DDL rolled back.
// Never use an application DATABASE_URL or any configured encryption key.
test("Postgres: migration, envelope, CAS, history, forget and account cascade", {
  skip: process.env.PEARL_TEST_MEMORY_PG !== "1",
}, async t => {
  const client = new Client({ host: "localhost", database: "postgres", port: 5432 });
  await client.connect();
  t.after(async () => { await client.query("rollback"); await client.end(); });
  const schema = `test_memory_${randomBytes(8).toString("hex")}`;
  await client.query(`begin; create schema ${schema}; set local search_path = ${schema};
    create table "user"(id text primary key, is_anonymous boolean default false);
    insert into "user"(id) values ('owner'), ('other');
    create table wiki_user_key(user_id text primary key, data_key_ciphertext text, key_id text,
      created_at timestamp, updated_at timestamp);`);
  await client.query(readFileSync(new URL("../lib/db/migrations/0089_pearl_memory.sql", import.meta.url), "utf8"));
  process.env.USER_DATA_ACTIVE_KEY_ID = "test";
  process.env.USER_DATA_MASTER_KEY_TEST = randomBytes(32).toString("base64");
  const fixture = `data:text/javascript,export const db=globalThis.testMemoryDb`;
  Object.assign(globalThis, { testMemoryDb: drizzle(client) });
  const hook = registerHooks({ resolve(name, context, next) {
    return name === "@/lib/db/client" ? { shortCircuit: true, url: fixture } : next(name, context);
  } });
  t.after(() => hook.deregister());
  const { loadStore, writeStore } = await import("../lib/memory/store.ts");
  const owner = { key: "scope", userId: "owner" };
  let migrations = 0;
  const legacy = async () => {
    migrations++;
    return { version: "abc", file: { lastAllocatedIndex: 42, entries: [{ index: 3, text: "short replies" }] } };
  };
  assert.equal((await loadStore(owner, legacy)).entries[0].index, 3);
  await Promise.all(["emails", "recipes", "outlines"].map(text => writeStore(owner, legacy, { type: "add", text })));
  const loaded = await loadStore(owner, legacy);
  assert.deepEqual(loaded.entries.map(e => e.index), [3, 43, 44, 45]);
  const { rows } = await client.query("select ciphertext from memory_fact");
  assert.ok(rows.every(r => r.ciphertext.startsWith("enc:v1:") && !r.ciphertext.includes("replies")));
  await writeStore(owner, legacy, { type: "history", enabled: false });
  await assert.rejects(writeStore(owner, legacy, { type: "clear", expectedVersion: loaded.version }), MemoryConflict);
  const forgotten = { type: "add", text: "I prefer cedar desks",
    evidence: { chatId: "original", turnId: "original-turn" } } as const;
  await writeStore(owner, legacy, forgotten);
  await writeStore(owner, legacy, { type: "clear" });
  await assert.rejects(writeStore(owner, legacy, forgotten), /forgotten/);
  const empty = await loadStore(owner, legacy);
  assert.equal(empty.entries.length, 0);
  assert.equal(empty.historyEnabled, false);
  assert.equal(migrations, 1);
  await assert.rejects(loadStore({ ...owner, userId: "other" }, legacy), MemoryConflict);
  await writeStore(owner, legacy, { type: "add", text: "fresh" });

  await client.query(`
    create table user_profile(user_id text primary key, display_name text);
    insert into user_profile values ('owner', 'Taylor');
    create table project(id text, user_id text);
    create table chat(id text primary key, user_id text, project_id text, eve_session jsonb,
      kind text default 'chat', automation_hidden boolean default false, custom_agent_id text,
      remote_agent_id text, builtin_specialist_key text, created_at timestamp default now(),
      title text default 'Delivery', quick_turns jsonb default '[]', spoken_turns jsonb default '[]');
    create table chat_event(chat_id text, event_index integer, created_at timestamp, event jsonb);
    insert into chat(id,user_id,eve_session) values ('active','owner','{"sessionId":"s"}'),
      ('next','owner','{"sessionId":"s2"}'), ('past','owner',null);
    update chat set quick_turns='[{"role":"user","text":"Cobalt2047 exports by Friday."}]' where id='past';
  `);
  await client.query(readFileSync(new URL("../lib/db/migrations/0090_chat_recall.sql", import.meta.url), "utf8"));
  const { syntheticFacts } = await import("../evals/memory/benchmark.ts");
  const { memoryScopeKey, memoryScopeValue, PROFILE_NAMESPACE } = await import("../lib/memory/profile-document.ts");
  const { default: memory } = await import("../agent/memory/profile.ts");
  const session = { id: "s", auth: { current: { principalId: "owner", principalType: "user",
    issuer: "better-auth", authenticator: "better-auth" } } };
  const value = memoryScopeValue("email", "owner")!;
  assert.equal(await memory.scope({ session }), value);
  const scope = { key: memoryScopeKey(PROFILE_NAMESPACE, value), value, namespace: PROFILE_NAMESPACE };
  const partition = { key: scope.key, userId: "owner" };
  const entries = syntheticFacts(2048);
  await loadStore(partition, async () => ({ version: "large", file: { entries, lastAllocatedIndex: 2047 } }));
  const messages = [{ role: "user", content: "What about Cobalt2047 exports?" }];
  const context = { session, messages, memory: { scope, slot: "profile" }, turn: { input: messages },
    abortSignal: new AbortController().signal };
  const recall = async (id = "s") => (await memory.provider.recall["turn.started"]({
    ...context, session: { ...session, id },
  })).messages.map(m => m.content);
  assert.match((await recall())[0], /Taylor/);
  await client.query("update user_profile set display_name='Ren' where user_id='owner'");
  const elapsed: number[] = [];
  for (let i = 0; i < 20; ++i) {
    const start = performance.now();
    const [core, facts, chats] = await recall(i % 2 ? "s" : "s2");
    elapsed.push(performance.now() - start);
    assert.match(core, /Ren/);
    assert.doesNotMatch(core, /Taylor/);
    assert.match(facts, /Cobalt2047/);
    assert.match(chats, /Friday/);
  }
  t.diagnostic(`Local warm provider p95: ${elapsed.sort((a, b) => a - b)[18].toFixed(1)} ms (20 reads, 2048 encrypted facts)`);
  await writeStore(partition, legacy, { type: "history", enabled: false });
  assert.doesNotMatch((await recall())[2], /Friday/);
  await client.query("update chat set automation_hidden=true where id='active'");
  assert.doesNotMatch((await recall()).join(" "), /Ren|Cobalt/);
  assert.doesNotMatch((await recall("unbound")).join(" "), /Ren|Cobalt/);
  await client.query(`delete from "user" where id='owner'`);
  assert.equal((await client.query("select * from memory_fact")).rowCount, 0);
});
