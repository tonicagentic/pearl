import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { HistoryPage, TranscriptPage } from "../lib/chat/offline-history.ts";

// PEARL_TEST_HISTORY_PG=1 node --experimental-test-module-mocks
// --import ./scripts/register-at-alias.mjs --test tests/offline-history.test.ts
test("authenticated history pages include early text, quick and voice; exclude hidden or foreign rows", {
  skip: process.env.PEARL_TEST_HISTORY_PG !== "1",
}, async (t) => {
  const dir = mkdtempSync("/tmp/pearl-history-");
  const data = `${dir}/db`;
  const pool = new Pool({ host: dir, database: "postgres", user: "tester", port: 5432 });
  let started = false;
  t.after(async () => {
    await pool.end();
    if (started) execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  });
  execFileSync("initdb", ["-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${dir}/log`, "-o", `-k ${dir} -h '' -p 5432`, "-w", "start"]);
  started = true;
  await pool.query(`
    create table chat (
      id text primary key, user_id text, title text, updated_at timestamp default now(),
      project_id text, builtin_specialist_key text, custom_agent_id text, kind text default 'chat',
      automation_hidden boolean default false, eve_session jsonb, pending_user_message text,
      spoken_turns jsonb default '[]', quick_turns jsonb default '[]'
    );
    create table chat_event (id text, chat_id text, event_index int, event jsonb);
    insert into chat (id, user_id, title, automation_hidden)
      values ('a','owner','Long',false), ('b','owner','Other',false),
             ('c','owner','Hidden',true), ('d','stranger','Foreign',false);
    insert into chat (id, user_id) select 'z' || n, 'owner' from generate_series(1,65) as n;
    update chat set kind = 'job', builtin_specialist_key = 'researcher' where id = 'a';
    update chat set builtin_specialist_key = 'retired' where id = 'b';
    update chat set spoken_turns = '[{"id":"live:1","role":"user","text":"spoken"}]',
      quick_turns = '[{"id":"quick:1","role":"assistant","text":"quick","jobHandoff":"private"}]',
      eve_session = '{"token":"private"}' where id='b';
    insert into chat_event select 'event-' || n, 'a', n, jsonb_build_object(
      'type','content.completed', 'data',jsonb_build_object('kind','text','phase','reply','value','message-' || n)
    ) from generate_series(1,2001) as n;
    insert into chat_event select 'e', id, 0, '{"type":"delivery.consumed","data":{"parts":[{"type":"text","text":"hello"}]}}'
      from chat where id in ('a','c','d');
    insert into chat_event values ('x', 'a', -1, '{"type":"delivery.consumed","data":{"parts":[{"type":"text","text":"private"}]}}');
  `);
  await pool.query(readFileSync("lib/db/migrations/0087_chat_work_mode.sql", "utf8"));
  t.mock.module("../lib/db/client.ts", { exports: { db: drizzle(pool) } });
  t.mock.module("../lib/setup.ts", { exports: {
    getSetupStatus: () => ({ appReady: true, storageMode: "database" }),
  } });
  t.mock.module("../lib/session.ts", { exports: {
    getServerViewer: (_: unknown, headers: Headers) =>
      headers.get("authorization") === "Bearer fixture" ? { id: "owner" } : null,
  } });
  const { POST } = await import("../app/api/chats/history/route.ts");
  async function call<T>(body: unknown, status = 200): Promise<T> {
    const response = await POST(new Request("http://test.local/api/chats/history", {
      method: "POST", body: JSON.stringify(body),
      headers: status === 401 ? {} : { authorization: "Bearer fixture" },
    }));
    assert.equal(response.status, status);
    const text = await response.text();
    assert.ok(!text.includes("private"));
    return JSON.parse(text);
  }
  await call({ kind: "list", cursor: null }, 401);
  await call({ kind: "text", ids: [], cursor: null }, 400);
  const first = await call<HistoryPage>({ kind: "list", cursor: null });
  assert.equal(first.chats[0]?.mode, "durable");
  assert.equal(first.chats[1]?.mode, "quick");
  assert.equal(first.chats[0]?.workMode, "researcher");
  assert.equal(first.chats[1]?.workMode, "auto");
  assert.equal(first.chats[2]?.workMode, "auto");
  assert.match(first.chats[0]!.revision, /:2001$/);
  assert.ok(first.nextCursor);
  const last = await call<HistoryPage>({ kind: "list", cursor: first.nextCursor });
  assert.equal(last.nextCursor, null);
  const ids = new Set([...first.chats, ...last.chats].map((row) => row.id));
  assert.equal(ids.size, 67);
  assert.ok(!ids.has("c") && !ids.has("d"));
  const messages: string[] = [];
  let cursor: TranscriptPage["nextCursor"] = null;
  do {
    const page: TranscriptPage = await call({ kind: "text", ids: ["a", "b", "c", "d"], cursor });
    for (const chunk of page.chunks) {
      assert.ok(chunk.id === "a" || chunk.id === "b");
      messages.push(...chunk.turns.map((turn) => turn.text));
    }
    cursor = page.nextCursor;
  } while (cursor);
  assert.deepEqual(messages, [
    "hello", ...Array.from({ length: 2001 }, (_, i) => `message-${i + 1}`), "spoken", "quick",
  ]);
});
