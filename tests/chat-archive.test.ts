import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { SessionStreamEvent } from "eve/client";
import { archiveEvent } from "../lib/chat/archive.ts";
import {
  backfillChatArchives, captureChatArchiveFact, chatArchiveCoverage,
  readChatArchive, repairChatArchives,
} from "../lib/db/chat-archive.ts";
import { pruneAppendOnlyChatData } from "../lib/db/retention.ts";
import { sendBoundScheduledTurn } from "../agent/lib/bound-scheduled-delivery.ts";
import type { ChannelSource } from "eve/channels";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

const at = new Date("2026-01-02T03:04:05.000Z");
function event(type: string, data: object, line: number, index = 0, endOfLine = true) {
  return { type, data, scope: { turnId: "turn" }, meta: {
    at: new Date(+at + line * 1000).toISOString(),
    position: { line, index }, endOfLine,
  } } as SessionStreamEvent;
}

test("archive projects display facts, not raw payloads or inputs", () => {
  const project = (e: SessionStreamEvent) => archiveEvent(e, {
    key: "fact", sessionId: "s", line: e.meta.position.line, slot: 0,
    legacyIndex: null, occurredAt: e.meta.at,
  })?.fact;
  assert.deepEqual(project(event("call.requested", {
    callId: "1", capability: { kind: "tool", name: "search" }, input: { accessToken: "secret" },
  }, 0)), { kind: "tool", callId: "1", label: "search" });
  assert.equal(project(event("call.requested", {
    callId: "1", capability: { kind: "tool", name: "search", hidden: true },
  }, 0)), undefined);
  assert.equal(project(event("content.completed", {
    partId: "p", kind: "reasoning", phase: "reply", value: "private",
  }, 0)), undefined);
  assert.equal(project(event("interaction.opened", {
    interactionId: "1", request: { kind: "sign-in", signIn: { grant: "secret" } },
  }, 0)), undefined);
  assert.deepEqual(project(event("delivery.consumed", {
    turnId: "turn", history: [{ role: "user", text: "already saved" }],
    parts: [{ kind: "file", filename: "image.png", mediaType: "image/png", data: "bytes" }],
  }, 0)), {
    kind: "message", role: "user", text: "", references: [{ name: "image.png", mediaType: "image/png" }],
  });
});

test("server-side capture and repair with isolated Postgres", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  const db = await chatPostgres(t);
  await db.query(`
    create table chat(id text primary key, user_id text, eve_session jsonb,
      spoken_turns jsonb default '[]', quick_turns jsonb default '[]', created_at timestamp default now());
    create table agent_attachment(id text primary key, user_id text);
    create table agent_file_revision(chat_id text, path text, revision integer);
    create table chat_event(chat_id text references chat(id) on delete cascade, event_index integer,
      event jsonb, created_at timestamp default now(), primary key(chat_id, event_index));
    insert into chat(id,user_id,eve_session) values
      ('chat','owner','{"sessionId":"s","_archiveStart":0}'), ('legacy','owner',null),
      ('expired','owner','{"sessionId":"gone","_archiveStart":0}'), ('scheduled','owner',null);
  `);
  await db.query(readFileSync("lib/db/migrations/0107_chat_archive.sql", "utf8"));

  const input = event("delivery.consumed", {
    turnId: "turn", parts: [{ kind: "text", text: "Question" }],
  }, 1);
  const unselected = event("content.completed", { partId: "p0", phase: "reply", kind: "text", value: "Not selected" }, 2);
  const reply = event("content.completed", { partId: "p1", phase: "reply", kind: "text", value: "Answer" }, 3, 0, false);
  const settled = event("turn.settled", { turnId: "turn", outcome: "completed", reply: ["p1"] }, 3, 1);
  const ended = event("session.ended", { outcome: "completed" }, 4);
  const capture = (e: SessionStreamEvent, user = "owner") =>
    captureChatArchiveFact(e, "s", user, e.meta.position, new Date(e.meta.at));

  const scheduledSource = {
    async create() {
      return {
        created: true,
        session: {
          id: "schedule-run",
          async send() {
            const { rows } = await db.query("select chat_id from chat_archive_session where session_id = 'schedule-run'");
            assert.deepEqual(rows, [{ chat_id: "scheduled" }]);
            for (const e of [input, reply, settled]) {
              assert(await captureChatArchiveFact(e, "schedule-run", "owner", e.meta.position, new Date(e.meta.at)));
            }
            return { sessionId: "schedule-run", deliveryId: "accepted" };
          },
        },
      };
    },
  } as unknown as ChannelSource;
  const auth = {
    principalType: "user" as const, principalId: "owner", authenticator: "test", issuer: "test", subject: "owner",
  };
  await assert.rejects(sendBoundScheduledTurn(scheduledSource, "scheduled", "other", "Question", { auth }), /owner/);
  assert.equal((await sendBoundScheduledTurn(scheduledSource, "scheduled", "owner", "Question", {
    auth, idempotencyKey: "schedule-occurrence",
  })).deliveryId, "accepted");
  assert.equal((await readChatArchive("owner", "scheduled")).entries.length, 2);
  await db.query("delete from chat where id = 'scheduled'");

  assert.equal(await capture(input, "other"), false);
  assert.equal(await capture(input), true);
  await capture(settled);
  await repairChatArchives(async function* (_id, start) {
    assert.equal(start, 0);
    yield event("session.started", {}, 0);
    yield input;
    yield unselected;
    yield reply;
    throw new Error("reader dropped before line completed");
  }, "s");
  assert.deepEqual((await readChatArchive("owner", "chat")).entries.map(row => row.fact.kind), ["message"]);
  await capture(ended);
  await repairChatArchives(async function* (_id, start) {
    assert.equal(start, 3);
    yield reply;
    yield settled;
    yield ended;
  }, "s");
  const page = await readChatArchive("owner", "chat", undefined, 1);
  assert.deepEqual(page.entries.map(row => row.fact), [{ kind: "message", role: "assistant", text: "Answer", references: [] }]);
  assert.equal((await readChatArchive("owner", "chat", page.nextBefore!)).entries.length, 1);
  assert.equal((await readChatArchive("other", "chat")).entries.length, 0);
  assert.equal((await chatArchiveCoverage())?.pendingSessions, 0);

  await captureChatArchiveFact(ended, "gone", "owner", ended.meta.position, new Date(ended.meta.at));
  await repairChatArchives(async function* () {
    throw Object.assign(new Error("Expired stream"), { code: "session_expired" });
  }, "gone");
  assert.equal((await chatArchiveCoverage())?.unavailableSessions, 1);
  assert.equal((await chatArchiveCoverage())?.completeSessions, 1);

  await db.query("insert into chat_event(chat_id,event_index,event) values ('legacy',27,$1)", [input]);
  await db.query("insert into agent_file_revision select 'chat','/draft',generate_series(1,21)");
  await backfillChatArchives();
  await backfillChatArchives();
  assert.equal((await chatArchiveCoverage())?.chatsWithHistoryGaps, 1);
  assert.equal((await readChatArchive("owner", "legacy")).entries.length, 1);
  await db.query(`update chat set spoken_turns = '[{"id":"voice","role":"user","text":"Later call"}]' where id = 'legacy'`);
  await backfillChatArchives();
  await backfillChatArchives();
  assert.equal((await readChatArchive("owner", "legacy")).entries.length, 2);
  assert.deepEqual(await pruneAppendOnlyChatData(), { eventsDeleted: 0, revisionsDeleted: 1 });
  // The reader can have an open stream when the chat and its job disappear.
  await db.query("update chat_archive_session set status = 'pending', next_line = 0 where session_id = 's'");
  await repairChatArchives(async function* () {
    yield event("session.started", {}, 0);
    await db.query("delete from chat where id = 'chat'");
    yield input;
  }, "s");
  assert.equal(await capture(input), false);
  assert.equal((await readChatArchive("owner", "chat")).entries.length, 0);
  assert.equal((await db.query("select 1 from chat_archive_session where session_id = 's'")).rowCount, 0);
});
