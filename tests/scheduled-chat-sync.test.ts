import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { SessionStreamEvent } from "eve/client";

import { listUserActivity } from "../lib/activity/log.ts";
import { listAutomations, setAutomationLastChat } from "../lib/automations/store.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";
import {
  appendChatEventForSession,
  createChat,
  getChatForUser,
  getChatHistoryPageForUser,
  listChatsByUser,
  markChatPendingMessage,
  saveChatSessionState,
  saveChatSnapshot,
  searchChatsForUser,
  skipChatAuthorization,
} from "../lib/db/queries.ts";

// PEARL_TEST_POSTGRES=1 runs against a disposable socket-only cluster.
test("scheduled chats separate presence, transcript offsets and quiet history", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async (t) => {
  const client = await chatPostgres(t);
  await client.query(`
    CREATE TABLE chat (
      id text PRIMARY KEY, user_id text, title text, eve_session jsonb,
      pending_user_message text, pending_user_message_created_at timestamp,
      browser_sandbox_name text, browser_control_secret text, desktop_sandbox_name text,
      desktop_viewer_url text, previews jsonb, created_at timestamp DEFAULT now(),
      last_read_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now(),
      project_id text, goal_id text, custom_agent_id text, remote_agent_id text,
      builtin_specialist_key text, quick_turns jsonb DEFAULT '[]', spoken_turns jsonb DEFAULT '[]'
    );
    CREATE TABLE custom_agent (
      id text, name text, accent text, instructions text, mark_shape text,
      mark_talk text, mark_brows text, mark_gaze text
    );
    CREATE TABLE chat_event (
      id text, chat_id text, event_index integer, event jsonb,
      created_at timestamp DEFAULT clock_timestamp(), UNIQUE(chat_id,event_index)
    );
    CREATE TABLE feed_action_card (user_id text, chat_id text, source text);
    CREATE TABLE pearl_automation (
      id text, user_id text, name text, instructions text, trigger_kind text DEFAULT 'weekly',
      trigger_config jsonb DEFAULT '{}', timezone text DEFAULT 'UTC', enabled boolean DEFAULT true,
      notify_push boolean, notify_email boolean, eve_schedule_name text, last_chat_id text,
      created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()
    );
    INSERT INTO chat (id,user_id,title) VALUES
      ('old','u','Monitor'), ('saved','v','Monitor'), ('replied','v','Monitor');
    INSERT INTO pearl_automation (id,user_id,name,eve_schedule_name,last_chat_id)
      VALUES ('a','u','Monitor','schedule','old'), ('b','v','Monitor','other','saved'),
             ('c','v','Monitor','third','replied');
    INSERT INTO chat_event (id,chat_id,event_index,event) VALUES
      ('a','old',-33,'{"type":"turn.started","data":{"turnId":"turn_0"}}'),
      ('b','old',-34,'{"type":"delivery.consumed"}'),
      ('c','old',-1249,'{"type":"turn.settled","data":{"turnId":"turn_0","outcome":"completed"}}'),
      ('d','saved',-65,'{"type":"turn.settled","data":{"outcome":"completed","reply":[]}}'),
      ('e','saved',0,'{"type":"content.delta"}'),
      ('f','replied',-65,'{"type":"turn.settled","data":{"outcome":"completed","reply":["part"]}}');
  `);
  const migration = await readFile("lib/db/migrations/0081_quiet_automation_checks.sql", "utf8");
  await client.query(migration);
  await client.query(await readFile("lib/db/migrations/0084_chat_history.sql", "utf8"));
  await client.query(await readFile("lib/db/migrations/0087_chat_work_mode.sql", "utf8"));
  await client.query(await readFile("lib/db/migrations/0092_chat_transcript.sql", "utf8"));
  assert.equal((await listChatsByUser("v")).length, 2);
  const old = await getChatForUser("old", "u");
  assert.equal(old?.nextEventIndex, 0);
  assert.equal(old?.hydratedFromIndex, 0);
  assert.deepEqual(old.events, []);
  await saveChatSnapshot({ chatId: "old", userId: "u", session: old.session, events: [] });
  const unchanged = await client.query("SELECT updated_at = created_at AS same FROM chat WHERE id = 'old'");
  assert.equal(unchanged.rows[0].same, true);
  assert.deepEqual(await listChatsByUser("u"), []);
  assert.deepEqual(await searchChatsForUser("u", "Monitor"), []);
  const [schedule] = await listAutomations("u");
  assert.ok(schedule?.lastQuietCheckAt);
  assert.equal(schedule.lastChatId, null);
  const history = () => listUserActivity("u", { category: "automation" });
  const [check] = await history();
  assert.equal(check?.detail, "Checked · No changes");
  assert.equal(check.createdAt, schedule.lastQuietCheckAt);
  assert.ok(!check.chatId);

  const start = async () => {
    const { id } = await createChat("u", { automationTitle: "Monitor" });
    await setAutomationLastChat({ eveScheduleName: "schedule", chatId: id });
    await saveChatSessionState({ userId: "u", chatId: id, session: { sessionId: id, streamIndex: 0 } });
    return id;
  };
  const mirror = (sessionId: string, eventIndex: number, type: string, data: object) =>
    appendChatEventForSession({ sessionId, eventIndex, event: { type, data } as SessionStreamEvent });
  const quiet = await start();
  assert.deepEqual(await listChatsByUser("u"), []);
  for (let i = 0; i < 2; i++) {
    const result = await mirror(quiet, -65, "turn.settled", { outcome: "completed", reply: [] });
    assert.equal(result?.hidden, true);
  }
  assert.equal((await history()).filter(item => item.detail === "Checked · No changes").length, 2);
  for (const data of [
    { outcome: "completed", reply: ["part"] }, { outcome: "failed" }, { outcome: "cancelled" },
  ]) {
    const id = await start();
    await mirror(id, -33, "turn.started", { turnId: "turn_0" });
    const result = await mirror(id, -97, "turn.settled", data);
    assert.equal(result?.hidden, false);
    assert.notEqual(result.presence, "working");
    const [latest] = await listAutomations("u");
    assert.equal(latest?.lastChatId, id);
    assert.equal(latest.lastQuietCheckAt, null);
  }
  assert.equal((await listChatsByUser("u")).length, 3);
  const waiting = await start();
  const opened = await mirror(waiting, -33, "interaction.opened", {
    interactionId: "approval", request: { kind: "sign-in" },
  });
  assert.equal(opened?.presence, "waiting");
  const saved = await skipChatAuthorization({
    chatId: waiting, userId: "u", session: undefined,
    expectedSessionId: waiting, expectedNextIndex: 0,
    events: [{ type: "interaction.settled", data: { interactionId: "approval" } } as SessionStreamEvent],
  });
  assert.equal(saved.eventIndex, 0);
  assert.equal((await getChatForUser(waiting, "u"))?.nextEventIndex, 1);
  await markChatPendingMessage({ chatId: quiet, userId: "u", message: "Follow up" });
  await mirror(quiet, -129, "turn.settled", { outcome: "completed" });
  assert.ok((await listChatsByUser("u")).some(row => row.id === quiet));

  await t.test("long thread reopens on the active session and pages across replacement exactly once", async () => {
    const { id } = await createChat("u");
    const seed = async (sessionId: string, count: number, start: number) => {
      const events: object[] = [];
      const add = (type: string, data: object) => events.push({
        type, data, meta: { position: { line: events.length, index: 0 }, endOfLine: true },
      });
      add("session.started", {});
      for (let i = 0; i < count; i++) {
        const deliveryId = `d${i}`, turnId = `t${i}`;
        add("delivery.admitted", { deliveryId });
        add("turn.started", { turnId, follows: null, cause: { deliveryId } });
        add("delivery.consumed", { turnId, deliveryId, parts: [{ kind: "text", text: `${sessionId}-${i}` }] });
        if (i + 1 < count) add("turn.settled", { turnId, outcome: "completed", reply: [] });
      }
      await client.query("UPDATE chat SET eve_session = $2 WHERE id = $1", [id, { sessionId, streamIndex: events.length }]);
      await client.query(`INSERT INTO chat_event(id, chat_id, event_index, event)
        SELECT gen_random_uuid(), $1, $2::int + ord::int - 1, item
        FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS t(item, ord)`, [id, start, JSON.stringify(events)]);
      return events.length;
    };
    const end = await seed("old-session", 31, 0);
    const length = await seed("active-session", 26, end);
    const tail = await getChatForUser(id, "u");
    assert.ok(tail?.transcript && tail.hasOlder);
    assert.equal(tail.session?.streamIndex, length);
    assert.equal(tail.transcript.length, 24);
    assert.equal(tail.transcript.at(-1)?.text, "active-session-25");
    assert.equal(tail.nextEventIndex, end + length);
    let before = tail.hydratedFromIndex;
    const turns = [...tail.transcript];
    while (before > 0) {
      const page = await getChatHistoryPageForUser(id, "u", before);
      assert.ok(page && page.nextBeforeIndex != null && page.nextBeforeIndex < before);
      turns.unshift(...page.turns);
      before = page.nextBeforeIndex;
      assert.equal(page.hasOlder, before > 0);
    }
    assert.equal(turns.length, 57);
    assert.equal(new Set(turns.map(turn => turn.id)).size, 57);
    assert.equal(turns[30]?.text, "old-session-30");
    assert.equal(turns[31]?.text, "active-session-0");
  });
});
