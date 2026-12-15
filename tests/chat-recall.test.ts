import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { chatRecallQuery } from "../lib/memory/chat-recall-query.ts";

test("recall rejects filler and bounds literal search terms", () => {
  assert.equal(chatRecallQuery("What did we talk about last month?"), null);
  assert.equal(chatRecallQuery("!& |' :---"), null);
  assert.deepEqual(chatRecallQuery("Juniper & !'Café':* | juniper")?.terms, ["juniper", "café"]);
  assert.equal(chatRecallQuery(Array.from({ length: 50 }, (_, i) => `term${i}`).join(" "))?.terms.length, 12);
});

test("dates use half-open UTC calendar windows and invalid ranges fail closed", () => {
  const now = new Date("2026-01-02T03:04:05Z");
  for (const [filter, start, end] of [
    ["last month", "2025-12-01", "2026-01-01"],
    ["last week", "2025-12-22", "2025-12-29"],
    ["February 2024", "2024-02-01", "2024-03-01"],
    ["between December 2025 and February 2026", "2025-12-01", "2026-03-01"],
    ["2024-02-29", "2024-02-29", "2024-03-01"],
    ["2024-01-02 through 2024-02-29", "2024-01-02", "2024-03-01"],
  ]) {
    assert.deepEqual(chatRecallQuery(`Juniper ${filter}`, now), {
      terms: ["juniper"], range: { start: new Date(start), end: new Date(end) }, entity: undefined,
    });
  }
  assert.equal(chatRecallQuery("Juniper 2023-02-29"), null);
  assert.equal(chatRecallQuery("Juniper 2025-05 to 2024-05"), null);
});

// Run with PEARL_TEST_RECALL_PG=1 node --experimental-test-module-mocks
// --import ./scripts/register-at-alias.mjs --test tests/chat-recall.test.ts
// Exercise the actual migration on a disposable socket, never DATABASE_URL.
test("search projects only eligible visible evidence and checks the live session and scope", {
  skip: process.env.PEARL_TEST_RECALL_PG !== "1",
}, async t => {
  const dir = mkdtempSync("/tmp/pearl-recall-");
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

  const source = readFileSync(new URL("../lib/db/migrations/0090_chat_recall.sql", import.meta.url), "utf8");
  const fixtures = `
    create table project(id,user_id) as values ('p','owner'), ('q','other');
    create table chat as (
      select id, case id when 'foreign' then 'other' else 'owner' end as user_id,
        case when id in ('current', 'otherproject') then 'p' when id = 'invalid' then 'q' end as project_id,
        case id when 'job' then 'job' else 'chat' end as kind,
        id = 'hidden' as automation_hidden, case when id = 'agent' then 'agent' end as custom_agent_id,
        case when id = 'remote' then 'remote' end as remote_agent_id,
        case when id = 'specialist' then 'coder' end as builtin_specialist_key,
        jsonb_build_object('sessionId',case when id like 'duplicate%' then 'ambiguous' else id end) as eve_session,
        '2025-01-01'::timestamp as created_at, 'My birthday is private' as title,
        case when id in ('past', 'otherproject') then
          '[{"role":"assistant","text":"Juniper quick","jobHandoff":"private"}]'::jsonb
          else '[{"role":"assistant","text":"Juniper private"}]'::jsonb end as quick_turns,
        '[{"role":"user","text":"Juniper voice"}]'::jsonb as spoken_turns
      from unnest(array['active','past','current','otherproject','job','foreign','hidden','agent',
        'invalid','specialist','remote','duplicate1','duplicate2']) id
    );
    alter table chat add primary key (id);
    create table chat_event as (
      select 'past' as chat_id, n::int - 2 as event_index, '2026-02-01'::timestamp as created_at, event
      from jsonb_array_elements('[
        {"type":"delivery.consumed","data":{"parts":[{"type":"text","text":"Juniper private mirror"}]}},
        {"type":"delivery.consumed","data":{"parts":[{"type":"file","text":"Juniper private file"},
          {"kind":"text","text":"Juniper release"},{"type":"text","text":"[Attached PDF: private]"}],
          "history":[{"role":"user","text":"Juniper voice"},{"role":"system","text":"Juniper private"}]}},
        {"type":"delivery.consumed","data":{"parts":[{"type":"text","text":"Juniper launch"}]}},
        {"type":"content.completed","data":{"kind":"text","phase":"reply","value":"Juniper confirmed"}},
        {"type":"content.completed","data":{"kind":"text","phase":"narration","value":"Juniper private"}},
        {"type":"content.completed","data":{"kind":"text","value":{"echo":"Juniper private"}}},
        {"type":"content.completed","data":{"kind":"reasoning","value":"Juniper private"}},
        {"type":"call.settled","data":{"value":"Juniper private"}},
        {"type":"content.completed","data":{"kind":"text","value":"Juniper private password"}},
        {"type":"content.completed","data":{"kind":"text","value":"Juniper my    name is private"}},
        {"type":"content.completed","data":{"kind":"text","value":"Juniper private health notes"}},
        {"type":"content.completed","data":{"kind":"text","value":"Juniper private salary"}},
        {"type":"content.completed","data":{"kind":"text","value":"Juniper private diagnosis"}},
        {"type":"content.completed","data":{"kind":"text","value":"Juniper private OTP"}},
        {"type":"content.completed","data":{"kind":"text","value":"Juniper private passport"}},
        {"type":"content.completed","data":{"kind":"text","value":"Juniper private birthdate"}}
      ]'::jsonb) with ordinality as events(event,n)
    );
  `;
  await pool.query(fixtures);
  await pool.query(source);
  t.mock.module("../lib/db/client.ts", { exports: { db: drizzle(pool) } });
  const { resolveRecallChat, searchChatEvidence } = await import("../lib/memory/chat-recall.ts");
  const userId = "owner";
  const input = { userId, projectId: null, query: "Juniper", sessionId: "active", limit: 20 };
  for (const id of ["job", "agent", "remote", "specialist", "hidden", "foreign", "invalid", "deleted", "ambiguous", ""]) {
    assert.equal(await resolveRecallChat(userId, id), null);
    assert.deepEqual(await searchChatEvidence({ ...input, sessionId: id }), []);
  }
  assert.deepEqual(await resolveRecallChat(userId, "current"), { chatId: "current", projectId: "p" });
  assert.deepEqual(await searchChatEvidence({ ...input, projectId: "p" }), []);
  assert.deepEqual(await searchChatEvidence({ ...input, chatId: "past" }), []);
  assert.deepEqual(await searchChatEvidence({ ...input, sessionId: undefined }), []);
  const rows = await searchChatEvidence({ ...input, sessionId: "current", projectId: "p" });
  assert.equal(rows.length, 2);
  assert.ok(rows.every(row => row.chatId === "otherproject" && row.title === "Chat"));
  const visible = await searchChatEvidence({ ...input, query: "Juniper February 2026" });
  assert.deepEqual(visible.map(row => row.text), ["Juniper release", "Juniper launch", "Juniper confirmed"]);
  assert.ok(visible.every(row => row.chatId === "past" && row.date === "2026-02-01T00:00:00.000Z"));
  assert.deepEqual(visible.map(row => row.role), ["user", "user", "assistant"]);
  assert.deepEqual((await searchChatEvidence(input)).map(row => row.text),
    ["Juniper release", "Juniper launch", "Juniper voice", "Juniper confirmed", "Juniper quick"]);
  assert.deepEqual(await searchChatEvidence({ ...input, query: "Did Maple launch or release?" }), []);
  assert.deepEqual(await searchChatEvidence({ ...input, query: "What about Juniper release?" }), [visible[0]]);
  assert.deepEqual(await searchChatEvidence({ ...input, query: "Juniper private" }), []);
  assert.deepEqual(await searchChatEvidence({ ...input, since: new Date("2026-02-01") }), []);
  assert.deepEqual(await searchChatEvidence({ ...input, query: "Juniper release", excludedChatIds: ["past"] }), []);
  assert.equal((await searchChatEvidence({ ...input, chatId: "active", sessionId: undefined, limit: 1 })).length, 1);
  await pool.query(`insert into chat_event values ('past', 50, now(),
    '{"type":"delivery.consumed","data":{"parts":[{"type":"text","text":"Juniper saffron"}]}}')`);
  assert.equal((await searchChatEvidence({ ...input, query: "saffron" })).length, 1);
  await pool.query("delete from chat_event where event_index=50");
  assert.deepEqual(await searchChatEvidence({ ...input, query: "saffron" }), []);
  await pool.query("update chat set automation_hidden=true where id='past'");
  assert.deepEqual(await searchChatEvidence(input), []);
  await pool.query("update chat set automation_hidden=false where id='past'");
  assert.equal((await searchChatEvidence(input)).length, 5);
  await pool.query("delete from chat where id='past'");
  assert.equal((await pool.query("select 1 from pearl_recall_index where chat_id='past'")).rowCount, 0);
});
