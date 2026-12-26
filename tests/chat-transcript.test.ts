import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { SessionStreamEvent } from "eve/client";
import { ChatWriteConflict } from "../lib/db/chat-write.ts";
import { prepareChat, prepareChatInput } from "../lib/db/prepare-chat.ts";
import {
  appendChatEvents, saveChatSessionState, saveChatSnapshot, skipChatAuthorization,
} from "../lib/db/queries.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

const scope = { chatId: "c", userId: "owner" };
const session = (sessionId: string, streamIndex: number) => ({ sessionId, streamIndex });
const fact = (line: number, index = 0, endOfLine = true, type = "turn.started", next?: number) => ({
  type, data: { turnId: `turn_${line}` }, meta: { position: { line, index }, endOfLine, next },
}) as SessionStreamEvent;
const rows = (start: number, ...events: SessionStreamEvent[]) =>
  events.map((event, offset) => ({ event, eventIndex: start + offset }));

// PEARL_TEST_POSTGRES=1 node --import ./scripts/register-at-alias.mjs --test tests/chat-transcript.test.ts
test("atomic transcript writes with independent PostgreSQL connections", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  const pool = await chatPostgres(t);
  await pool.query(`
    create table "user"(id text primary key);
    insert into "user" values ('owner');
    create table project(id text, user_id text);
    create table chat(
      id text primary key, user_id text, title text, eve_session jsonb, project_id text,
      updated_at timestamp default now(), builtin_specialist_key text,
      pending_user_message text, pending_user_message_created_at timestamp,
      automation_hidden boolean default false, spoken_turns jsonb default '[]', quick_turns jsonb default '[]',
      code_manifest jsonb
    );
    create table chat_event(
      id text primary key, chat_id text references chat(id), event_index integer, event jsonb,
      created_at timestamp default now(), unique(chat_id, event_index)
    );
    create table pearl_automation(user_id text, last_chat_id text);
    create table feed_action_card(user_id text, chat_id text, source text);
  `);
  for (const file of ["0084_chat_history", "0085_chat_delivery", "0087_chat_work_mode", "0092_chat_transcript"]) {
    await pool.query(readFileSync(`lib/db/migrations/${file}.sql`, "utf8"));
  }
  await pool.query(`
    insert into chat(id,user_id,title) values ('c','owner','Chat'),('other','owner','Other');
    insert into chat_event(id,chat_id,event_index,event) values ('mirror','c',-33,'{"type":"turn.started"}');
  `);
  const state = async () => (await pool.query(`
    select eve_session, pending_user_message,
      (select jsonb_agg(event order by event_index) from chat_event where chat_id=c.id and event_index>=0) as events
    from chat c where id='c'
  `)).rows[0];
  const first = {
    ...scope, expectedSessionId: null, expectedNextIndex: 0,
    session: { ...session("one", 1), inbox: "original", _archiveStart: 100 },
    events: rows(0, fact(0, 0, false, "session.started"), fact(0, 1)),
  };

  await t.test("two identical binds and a lost acknowledgment commit exactly once", async () => {
    await Promise.all([appendChatEvents(first), appendChatEvents(first)]);
    await appendChatEvents(first);
    const current = await state();
    assert.equal(current.events.length, 2);
    assert.deepEqual(current.eve_session, { ...first.session, _archiveStart: 0 });
    assert.equal((await pool.query("select 1 from presence_outbox where chat_id='c'")).rowCount, 1);
    await assert.rejects(appendChatEvents({ ...first, userId: "other" }), ChatWriteConflict);
    await assert.rejects(saveChatSessionState({ ...scope, chatId: "other", session: session("one", 0) }), ChatWriteConflict);
  });

  const second = {
    ...scope, expectedSessionId: "one", expectedNextIndex: 2, session: session("one", 2),
    events: rows(2, fact(1)),
  };
  await t.test("gaps, overlap, partial lines and cursor-only advances are atomic conflicts", async () => {
    const before = await state();
    for (const events of [
      rows(-1, fact(1)), rows(3, fact(1)), [...rows(2, fact(1)), ...rows(4, fact(2))],
      rows(2, fact(1, 0, false)), rows(2, fact(1, 1)), rows(2, fact(0)), rows(2, fact(2)),
      rows(2, fact(1, 0, false), fact(1, 2)), rows(2, fact(1, 0, true, "turn.started", 1)),
    ]) await assert.rejects(appendChatEvents({ ...second, events }), ChatWriteConflict);
    await assert.rejects(appendChatEvents({ ...second, session: session("one", 99) }), ChatWriteConflict);
    await assert.rejects(appendChatEvents({ ...second, expectedSessionId: null }), ChatWriteConflict);
    await assert.rejects(appendChatEvents({ ...first, events: [...first.events, ...second.events] }), ChatWriteConflict);
    await assert.rejects(saveChatSessionState(second), ChatWriteConflict);
    await saveChatSessionState({ ...scope, session: { ...session("one", 0), inbox: "stale" } });
    assert.deepEqual(await state(), before);
  });

  await t.test("concurrent conflicting writers serialize, identical replay still works after growth", async () => {
    const variants = [second, { ...second, events: rows(2, fact(1, 0, true, "turn.settled")) }];
    const results = await Promise.allSettled(variants.map(appendChatEvents));
    const winner = results.findIndex(r => r.status === "fulfilled");
    assert.notEqual(winner, -1);
    assert.ok(results[1 - winner].status === "rejected" && results[1 - winner].reason instanceof ChatWriteConflict);
    await appendChatEvents(first);
    const current = await state();
    assert.equal(current.events.length, 3);
    assert.equal(current.events[2].type, variants[winner].events[0].event.type);
    assert.equal(current.eve_session.streamIndex, 2);
    assert.equal(current.eve_session.inbox, "original");
  });

  const swap = {
    ...scope, expectedSessionId: "one", expectedNextIndex: 3, session: session("two", 4),
    events: rows(3, fact(0, 0, true, "session.started", 4)),
  };
  await t.test("database failure after binding rolls back session and rows; replacement retry preserves boundary", async () => {
    const before = await state();
    await pool.query("alter table chat_event add constraint test_failure check (event_index <> 3)");
    await assert.rejects(appendChatEvents(swap), (err: Error & { cause?: { code: string } }) => err.cause?.code === "23514");
    assert.deepEqual(await state(), before);
    await pool.query("alter table chat_event drop constraint test_failure");
    await appendChatEvents(swap);
    await appendChatEvents(swap);
    await assert.rejects(appendChatEvents({ ...swap, expectedSessionId: "wrong" }), ChatWriteConflict);
    const current = await state();
    assert.equal(current.eve_session._archiveStart, 3);
    assert.equal(current.eve_session.streamIndex, 4);
    assert.deepEqual(current.events.slice(0, 3), before.events);
    assert.equal((await pool.query("select id from chat_event where event_index<0")).rows[0].id, "mirror");
  });

  await t.test("stale writers cannot swap or extend by append, authorization, snapshot or preparation", async () => {
    const before = await state();
    const stale = { ...scope, session: session("one", 0) };
    await assert.rejects(saveChatSessionState(stale), ChatWriteConflict);
    await assert.rejects(saveChatSessionState({ ...stale, expectedSessionId: "one", expectedNextIndex: 4 }), ChatWriteConflict);
    await assert.rejects(saveChatSessionState({ ...stale, expectedSessionId: "two", expectedNextIndex: 3 }), ChatWriteConflict);
    await assert.rejects(appendChatEvents({ ...scope, events: rows(4, fact(4)) }), ChatWriteConflict);
    await assert.rejects(appendChatEvents(first), ChatWriteConflict);
    await assert.rejects(skipChatAuthorization({ ...stale, events: [fact(4)] }), ChatWriteConflict);
    await assert.rejects(saveChatSnapshot({ ...stale, events: before.events }), ChatWriteConflict);
    await assert.rejects(saveChatSnapshot({ ...scope, session: session("two", 5),
      events: [fact(0), ...before.events.slice(1), fact(4)] }), ChatWriteConflict);
    assert.equal(await prepareChat("owner", prepareChatInput.parse({ ...stale, requestId: "stale" })), null);
    assert.equal(await prepareChat("owner", prepareChatInput.parse({ ...stale, requestId: "stale",
      expectedSessionId: "two", expectedNextIndex: 3 })), null);
    assert.deepEqual(await state(), before);
  });

  await t.test("snapshot and authorization retries do not clear a newer pending message", async () => {
    const snapshot = {
      ...scope, expectedSessionId: "two", expectedNextIndex: 4, session: session("two", 5),
      events: [...(await state()).events, fact(4)],
    };
    await saveChatSnapshot(snapshot);
    await pool.query("update chat set pending_user_message='after snapshot' where id='c'");
    await saveChatSnapshot(snapshot);
    assert.equal((await state()).pending_user_message, "after snapshot");
    const auth = {
      ...scope, expectedSessionId: "two", expectedNextIndex: 5, session: session("two", 6),
      events: [fact(5, 0, true, "interaction.settled")],
    };
    assert.equal((await skipChatAuthorization(auth)).eventIndex, 5);
    await pool.query("update chat set pending_user_message='new' where id='c'");
    assert.equal((await skipChatAuthorization(auth)).eventIndex, 5);
    assert.equal((await skipChatAuthorization({ ...auth, expectedNextIndex: undefined })).eventIndex, 5);
    const current = await state();
    assert.equal(current.pending_user_message, "new");
    assert.equal(current.events.length, 6);
    assert.equal(current.eve_session.streamIndex, 6);
    assert.equal(current.eve_session._archiveStart, 3);
  });

  await t.test("a guarded prepare competes with a cursor-only replacement at the same boundary", async () => {
    const guard = { expectedSessionId: "two", expectedNextIndex: 6 };
    const preparation = prepareChatInput.parse({
      ...scope, ...guard, requestId: "guarded", message: "new", session: session("three", 0),
    });
    const cursor = { ...scope, ...guard, session: session("four", 0) };
    const [prepared, saved] = await Promise.all([
      prepareChat("owner", preparation),
      saveChatSessionState(cursor).then(() => true, error => {
        assert.ok(error instanceof ChatWriteConflict);
        return false;
      }),
    ]);
    assert.notEqual(Boolean(prepared), saved);
    if (prepared) assert.deepEqual(await prepareChat("owner", preparation), prepared);
    else await saveChatSessionState(cursor);
    const current = await state();
    assert.equal(current.eve_session.sessionId, prepared ? "three" : "four");
    assert.equal(current.eve_session.streamIndex, 0);
    assert.equal(current.eve_session._archiveStart, 6);
    await assert.rejects(saveChatSessionState({ ...cursor, expectedSessionId: "wrong",
      session: session(current.eve_session.sessionId, 0) }), ChatWriteConflict);
  });

  await t.test("a zero-row replacement fences legacy writes; a split legacy cursor can catch up", async () => {
    const other = { ...scope, chatId: "other" };
    await saveChatSessionState({ ...other, session: session("warm", 0) });
    const replacement = {
      ...other, session: session("fresh", 0), expectedSessionId: "warm", expectedNextIndex: 0,
    };
    await saveChatSessionState(replacement);
    await assert.rejects(appendChatEvents({ ...other, events: rows(0, fact(0)) }), ChatWriteConflict);
    await appendChatEvents({ ...other, events: rows(0, fact(0), fact(1)), session: session("fresh", 2) });
    await saveChatSessionState(replacement);
    const otherState = async () => (await pool.query("select eve_session from chat where id='other'")).rows[0].eve_session;
    assert.equal((await otherState()).streamIndex, 2);
    // Simulate an archive written before this migration with one lost cursor update.
    await pool.query(`update chat set eve_session='{"sessionId":"fresh","streamIndex":1}' where id='other'`);
    await appendChatEvents({ ...other, session: session("fresh", 3), events: rows(2, fact(2)) });
    assert.equal((await otherState()).streamIndex, 3);
    // A skipped source line is not evidence of a split cursor update.
    await pool.query(`insert into chat_event(id,chat_id,event_index,event) values
      ('legacy-3','other',3,$1),('legacy-5','other',4,$2)`, [fact(3), fact(5)]);
    await assert.rejects(appendChatEvents({
      ...other, session: session("fresh", 7), events: rows(5, fact(6)),
    }), ChatWriteConflict);
    assert.equal((await otherState()).streamIndex, 3);
  });

  await t.test("sync route returns 409 without title work or a separate cursor write", async t => {
    const stubs: Record<string, string> = {
      "next/server": `export const NextResponse=Response, after=()=>{}`,
      "next/navigation": `export const redirect=()=>{}`,
      "@/lib/setup": `export const getSetupStatus=()=>({storageMode:"database"})`,
      "@/lib/session": `export const getServerViewer=()=>({id:"owner"})`,
      "@/lib/chat/generate-title": `export const firstUserTextFromEvents=()=>null, maybeUpgradeChatTitle=()=>{throw Error("unexpected title")}`,
    };
    const hook = registerHooks({ resolve(name, context, next) {
      if (Object.hasOwn(stubs, name)) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[name])}` };
      return next(name, context);
    } });
    t.after(() => hook.deregister());
    const { POST } = await import("../app/api/chats/[id]/sync/route.ts");
    const sync = (body: object) => POST(new Request("http://test.local/", {
      method: "POST", body: JSON.stringify(body),
    }), { params: Promise.resolve({ id: "c" }) });
    const before = await state();
    const stale = { session: session("one", 1), upgradeTitleFrom: "should not run" };
    for (const body of [stale, { ...stale, append: rows(6, fact(0)) }, { ...stale, events: before.events }]) {
      const response = await sync(body);
      assert.equal(response.status, 409);
      assert.deepEqual(await response.json(), { ok: false, conflict: true });
    }
    assert.deepEqual(await state(), before);
    const expectedSessionId = before.eve_session.sessionId;
    const body = { expectedSessionId, expectedNextIndex: 6, session: session(expectedSessionId, 1), append: rows(6, fact(0)) };
    assert.equal((await sync({ ...body, expectedNextIndex: -1 })).status, 400);
    assert.deepEqual(await (await sync(body)).json(), { ok: true });
    assert.deepEqual(await (await sync(body)).json(), { ok: true });
    assert.equal((await state()).events.length, 7);
  });
});
