import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { buildHistoryImport, HISTORY_IMPORT_BYTES } from "../lib/chat/history-import.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";
import { ChatWriteConflict } from "../lib/db/chat-write.ts";
import { claimChatHistory, HistoryClaimBusy } from "../lib/db/history-import.ts";
import { historyPage, transcriptPage } from "../lib/db/offline-history.ts";
import {
  appendChatEvent, appendChatEventForSession, clearChatPendingMessage, createChat, getChatForUser, listChatsPageByUser,
  markChatPendingMessage, persistSpokenTurnsForUser, saveChatSessionState, saveChatSnapshot, saveQuickTurnsForUser,
  saveSpokenTurnsForUser, searchChatsForUser,
} from "../lib/db/queries.ts";

const voice = { id: "live:c:0", role: "user" as const, text: "Voice line" };
const quick = { id: "quick:c:0", role: "assistant" as const, text: "Quick line" };
const consumed = (history: unknown[], text: string) => ({
  type: "delivery.consumed",
  data: { history, parts: [{ type: "text", text }] },
});

test("history projects text only, dedupes receipts and keeps repeated real turns", () => {
  const input = {
    spoken: [voice],
    quick: [{ ...quick, jobHandoff: { prompt: "never replay" } }, quick, { ...quick, text: " " }],
    importedIds: [voice.id],
  };
  assert.deepEqual(buildHistoryImport(input), [quick]);
  const archive = [
    { eventIndex: 1, event: consumed([voice], "yes") },
    { eventIndex: 2, event: { type: "call.requested", data: { input: "do it" } } },
    { eventIndex: 3, event: { type: "content.completed", data: { kind: "reasoning", value: "secret" } } },
    { eventIndex: 4, event: { type: "content.completed", data: { kind: "text", value: "reply" } } },
    { eventIndex: 5, event: consumed([voice, { id: "event:1", role: "user", text: "yes" }], "yes") },
  ];
  assert.deepEqual(buildHistoryImport({ ...input, archive }), [
    voice, { id: "event:1", role: "user", text: "yes" },
    { id: "event:4", role: "assistant", text: "reply" },
    { id: "event:5", role: "user", text: "yes" }, quick,
  ]);
  assert.deepEqual(buildHistoryImport({
    ...input,
    archive: [...archive, {
      eventIndex: 6, event: consumed([{ ...voice, text: "Different recording" }], "ok"),
    }],
  }).filter(t => t.text.includes("recording")), [
    { id: "import:6:voice:0", role: "user", text: "Different recording" },
  ]);
});

test("oversized histories have a bounded, retry-stable suffix without deleting source text", () => {
  const huge = { ...quick, text: "💎".repeat(HISTORY_IMPORT_BYTES) };
  const input = { spoken: [voice], quick: [huge], importedIds: [] };
  const history = buildHistoryImport(input);
  assert.equal(history.length, 1);
  assert.ok(Buffer.byteLength(JSON.stringify(history)) <= HISTORY_IMPORT_BYTES);
  assert.equal(history[0].id, `excerpt:${quick.id}`);
  assert.deepEqual(buildHistoryImport(input), history);
  assert.deepEqual(buildHistoryImport({ ...input, importedIds: [history[0].id] }), []);
  assert.equal(input.quick[0].text.length, HISTORY_IMPORT_BYTES * 2);
  const many = Array.from({ length: 1_500 }, (_, n) => ({ ...quick, id: `quick:c:${n}` }));
  const bounded = buildHistoryImport({ spoken: [], quick: many, importedIds: [] });
  assert.equal(bounded.at(-1)?.id, many.at(-1)?.id);
  assert.ok(bounded.length < many.length);
  assert.deepEqual(buildHistoryImport({
    spoken: [], quick: many, importedIds: bounded.map(t => t.id),
  }), []);
});

// Use only a temporary cluster, never a configured connection.
test("chat kind, ownership, migration, receipt races and expired context on PostgreSQL", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async (t) => {
  const client = await chatPostgres(t);
  await client.query(`
    CREATE TABLE chat (
      id text PRIMARY KEY, user_id text, title text, eve_session jsonb,
      pending_user_message text, pending_user_message_created_at timestamp,
      browser_sandbox_name text, browser_control_secret text, desktop_sandbox_name text,
      desktop_viewer_url text, previews jsonb, created_at timestamp default now(),
      automation_hidden boolean default false, quiet_checked_at timestamp,
      last_read_at timestamp default now(), updated_at timestamp default now(),
      project_id text, goal_id text, custom_agent_id text, remote_agent_id text,
      builtin_specialist_key text, code_manifest jsonb, business_entity_id text,
      quick_turns jsonb default '[]', spoken_turns jsonb default '[]'
    );
    CREATE TABLE custom_agent (id text, name text, accent text, instructions text,
      mark_shape text, mark_talk text, mark_brows text, mark_gaze text);
    CREATE TABLE chat_event (id text, chat_id text, event_index int, event jsonb,
      created_at timestamp default now(), UNIQUE(chat_id,event_index));
    CREATE TABLE pearl_automation (user_id text, last_chat_id text);
    CREATE TABLE feed_action_card (user_id text, chat_id text, source text);
    INSERT INTO chat (id, user_id, title, eve_session) VALUES ('old', 'u', 'Legacy', '{"sessionId":"old"}'),
      ('c', 'u', 'Chat', null), ('linked', 'u', 'Job link', null);
    UPDATE chat SET spoken_turns = '[{"id":"live:old:0","role":"user","text":"New recording"}]'
      WHERE id='old';
    INSERT INTO chat_event(id, chat_id, event_index, event) VALUES
      ('older','old',0,'{"type":"delivery.consumed","data":{"history":[{"id":"live:old:0","role":"user","text":"Old recording"}]}}');
    UPDATE chat SET quick_turns = '[{"id":"quick:c:0","role":"assistant","text":"Quick line",
      "startedSession":{"chatId":"linked"},"jobHandoff":{"prompt":"not searchable"}}]' WHERE id='c';
  `);
  const migration = await readFile("lib/db/migrations/0084_chat_history.sql", "utf8");
  await client.query(migration);
  await client.query(await readFile("lib/db/migrations/0087_chat_work_mode.sql", "utf8"));
  await client.query(await readFile("lib/db/migrations/0092_chat_transcript.sql", "utf8"));
  const older = await claimChatHistory({ userId: "u", chatId: "old", sessionId: "old" });
  assert.deepEqual(older.map(t => t.text), ["New recording"]);
  assert.notEqual(older[0].id, "live:old:0");
  const scope = { chatId: "c", userId: "u" };
  const prewarmed = { sessionId: "warm", streamIndex: 7, inbox: "opaque" };
  const normal = await createChat("u", { kind: "chat", pendingUserMessage: "Message", eveSession: prewarmed });
  assert.equal(normal.mode, "quick");
  await saveChatSessionState({
    chatId: normal.id, userId: "u", session: { sessionId: "warm", streamIndex: 0 },
  });
  const warm = (await client.query("select eve_session from chat where id=$1", [normal.id])).rows[0];
  assert.deepEqual(warm.eve_session, { ...prewarmed, _archiveStart: 0 });
  const job = await createChat("u", { kind: "job" });
  const legacy = await createChat("u", { pendingUserMessage: "Delegated" });
  await createChat("u", { automationTitle: "Hidden" });
  const jobs = await listChatsPageByUser("u", null, { mode: "durable" });
  const chats = await listChatsPageByUser("u", null, { mode: "quick" });
  // Both mode filters are legacy aliases for the same unified chat list.
  const visible = new Set(["old", "linked", job.id, legacy.id, "c", normal.id]);
  assert.deepEqual(new Set(jobs.items.map(item => item.id)), visible);
  assert.deepEqual(new Set(chats.items.map(item => item.id)), visible);
  assert.equal((await searchChatsForUser("u", "Quick line"))[0]?.mode, "quick");
  assert.deepEqual(await searchChatsForUser("u", "not searchable"), []);
  assert.equal(await saveSpokenTurnsForUser({ ...scope, turns: [voice] }), true);
  assert.deepEqual(await claimChatHistory({ ...scope, userId: "other" }), []);
  await markChatPendingMessage({ ...scope, message: "escalating" });
  await clearChatPendingMessage(scope);
  assert.equal(await saveQuickTurnsForUser({ ...scope, turns: [quick] }), false);
  await saveChatSessionState({ ...scope, session: { sessionId: "first", streamIndex: 0 } });
  const first = { ...scope, sessionId: "first" };
  assert.deepEqual(await claimChatHistory({ ...first, sessionId: "warm" }), []);
  assert.deepEqual(await claimChatHistory({ ...first, userId: "other", chatId: null }), []);
  const concurrent = await Promise.allSettled([claimChatHistory(first), claimChatHistory(first)]);
  assert.equal(concurrent.filter(c => c.status === "fulfilled").length, 1);
  assert.ok(concurrent.some(c => c.status === "rejected" && c.reason instanceof HistoryClaimBusy));
  assert.equal((await getChatForUser("c", "u"))?.quickTurns.length, 1);
  // Admission and unrelated deliveries are not acknowledgements.
  await appendChatEvent({ ...scope, eventIndex: 0, event: consumed([], "earlier") });
  await assert.rejects(claimChatHistory(first), HistoryClaimBusy);
  await client.query(`UPDATE chat SET history_claim = jsonb_set(history_claim,'{expiresAt}','0') WHERE id='c'`);
  const retry = await claimChatHistory(first);
  assert.deepEqual(retry, [voice, quick]);
  const secondVoice = { ...voice, text: "Another voice line" };
  const overlay = await persistSpokenTurnsForUser({ ...scope, turns: [secondVoice] });
  assert.deepEqual(await persistSpokenTurnsForUser({ ...scope, turns: [secondVoice] }), overlay);
  await appendChatEvent({ ...scope, eventIndex: 1, event: consumed(retry, "first question") });
  const pending = await claimChatHistory({ ...first, chatId: null });
  assert.deepEqual(pending.map(t => t.text), ["Another voice line"]);
  assert.notEqual(pending[0].id, voice.id);
  assert.equal(pending[0].id, overlay?.[1].id);
  await appendChatEvent({ ...scope, eventIndex: 2, event: consumed(pending, "follow-up") });
  assert.deepEqual(await claimChatHistory(first), []);
  const replacement = await claimChatHistory(scope);
  assert.deepEqual(replacement.map(t => t.text), [
    "earlier", "Voice line", "Quick line", "first question", "Another voice line", "follow-up",
  ]);
  await saveChatSessionState({ ...scope, session: { sessionId: "second", streamIndex: 0 },
    expectedSessionId: "first", expectedNextIndex: 3 });
  await appendChatEvent({ ...scope, eventIndex: 3, expectedSessionId: "second", event: consumed(replacement, "next question") });
  assert.deepEqual(await claimChatHistory({ ...scope, sessionId: "second" }), []);
  const list = await historyPage("u", null, ["c"]);
  assert.equal(list.chats[0].mode, "quick");
  const page = await transcriptPage("u", ["c"], null);
  assert.deepEqual(page.chunks.flatMap(c => c.turns.map(t => t.text)), [
    ...replacement.map(t => t.text), "next question",
  ]);
  assert.equal((await searchChatsForUser("u", "first question"))[0]?.mode, "quick");
  assert.equal((await searchChatsForUser("u", "Voice line"))[0]?.id, "c");
  const original = await getChatForUser("c", "u");
  assert.equal(original?.quickTurns[0]?.startedSession?.chatId, "linked");
  await assert.rejects(saveChatSnapshot({ ...scope, events: [], session: undefined }), ChatWriteConflict);
  assert.equal((await getChatForUser("c", "u"))?.nextEventIndex, 4);

  // Bind a replacement and acknowledge the cold claim in the same write.
  const next = await claimChatHistory(scope);
  await appendChatEvent({ ...scope, eventIndex: 4, event: consumed(next, "cold"),
    expectedSessionId: "second", expectedNextIndex: 4, session: { sessionId: "third", streamIndex: 0 } });
  assert.deepEqual(await claimChatHistory({ ...scope, sessionId: "third" }), []);

  // Simulate the server mirror winning an import with no client observer.
  const oversized = { ...voice, text: "X".repeat(HISTORY_IMPORT_BYTES * 2) };
  await saveSpokenTurnsForUser({ ...scope, turns: [oversized] });
  const third = { ...scope, sessionId: "third" };
  const excerpt = await claimChatHistory(third);
  assert.ok(excerpt[0].id.startsWith("excerpt:"));
  await appendChatEventForSession({ sessionId: "third", eventIndex: -33, event: consumed(excerpt, "large") });
  assert.deepEqual(await claimChatHistory(third), []);
  assert.equal((await getChatForUser("c", "u"))?.spokenTurns.at(-1)?.text, oversized.text);

  // Old clients can still append to unconverted threads, never to a migrated one.
  const oldQuick = await createChat("u");
  const oldScope = { chatId: oldQuick.id, userId: "u" };
  assert.equal(await saveQuickTurnsForUser({ ...oldScope, turns: [quick] }), true);
  assert.equal(await saveQuickTurnsForUser({ ...oldScope, turns: [] }), false);
  await markChatPendingMessage({ ...oldScope, message: "next" });
  assert.equal(await saveQuickTurnsForUser({ ...oldScope, turns: [quick] }), false);
  assert.equal((await getChatForUser(oldQuick.id, "u"))?.pendingUserMessage, "next");

  // Dark capture can be enabled before switching readers. When enabled,
  // mapped rows keep event:N identity; server-only rows need no client sync.
  await client.query(await readFile("lib/db/migrations/0107_chat_archive.sql", "utf8"));
  await client.query(`insert into chat_archive_fact(chat_id,source_key,legacy_index,occurred_at,fact)
    values ('c','eve:third:1:0',4,now(),'{"kind":"message","role":"user","text":"cold","references":[]}'),
      ('c','eve:third:3:0',null,now(),'{"kind":"message","role":"assistant","text":"Saved without a client","references":[]}')`);
  await client.query(`update chat set pending_user_message = 'cold',
    pending_user_message_created_at = now() - interval '1 second' where id = 'c';
    update chat_archive_fact set session_id = 'third', turn_id = 'no-observer' where source_key = 'eve:third:1:0';
    insert into chat_archive_fact(chat_id,source_key,session_id,turn_id,occurred_at,fact)
    values ('c','eve:third:4:0','third','no-observer',now(),'{"kind":"turn","outcome":"completed","reply":[]}')`);
  const { PEARL_CHAT_ARCHIVE_SERVER, PEARL_CHAT_ARCHIVE_READS } = process.env;
  assert.ok(!(await getChatForUser("c", "u"))?.transcript?.some(t => t.id === "eve:third:3:0"));
  process.env.PEARL_CHAT_ARCHIVE_SERVER = process.env.PEARL_CHAT_ARCHIVE_READS = "1";
  try {
    const archived = await getChatForUser("c", "u");
    assert.equal(archived?.pendingUserMessage, null);
    assert.equal(archived?.transcript?.filter(t => t.id === "event:4").length, 1);
    assert.equal(archived?.transcript?.find(t => t.id === "eve:third:3:0")?.text, "Saved without a client");
    assert.equal((await searchChatsForUser("u", "Saved without"))[0]?.id, "c");
    assert.equal((await searchChatsForUser("other", "Saved without")).length, 0);
    const exported = await transcriptPage("u", ["c"], null);
    const exportedTurns = exported.chunks.flatMap(chunk => chunk.turns);
    assert.equal(exportedTurns.filter(t => t.id === "event:4").length, 1);
    assert.equal(exportedTurns.filter(t => t.id === "eve:third:3:0").length, 1);
    assert.match((await historyPage("u", null, ["c"])).chats[0].revision, /:archive:/);
    assert.deepEqual((await transcriptPage("other", ["c"], null)).chunks, []);
  } finally {
    if (PEARL_CHAT_ARCHIVE_SERVER === undefined) delete process.env.PEARL_CHAT_ARCHIVE_SERVER;
    else process.env.PEARL_CHAT_ARCHIVE_SERVER = PEARL_CHAT_ARCHIVE_SERVER;
    if (PEARL_CHAT_ARCHIVE_READS === undefined) delete process.env.PEARL_CHAT_ARCHIVE_READS;
    else process.env.PEARL_CHAT_ARCHIVE_READS = PEARL_CHAT_ARCHIVE_READS;
  }
});
