import assert from "node:assert/strict";
import test from "node:test";
import type { SessionStreamEvent } from "eve/client";
import {
  archiveHistoryPath, archiveHistoryTurns, newScrollbackTurns, nextArchiveCursor,
  readArchivePage, remainingScrollback,
} from "../lib/chat/archive-scrollback.ts";
import type { ChatArchiveEntry } from "../lib/chat/shared-client-types.ts";

const row: ChatArchiveEntry = {
  id: "eve:session:10:2", sequence: 21, legacyIndex: 6, sessionId: "session",
  line: 10, slot: 2, occurredAt: "2026-01-01T00:00:00Z", turnId: "turn",
  fact: { kind: "message", role: "user", text: "again", references: [] },
};

test("archive paging uses a separate opaque cursor and tolerates a legacy response", () => {
  assert.equal(archiveHistoryPath("space / slash", 20),
    "/api/chats/space%20%2F%20slash?history=archive&archiveBefore=20");
  assert.equal(readArchivePage({ chat: { id: "old" } }), null);
  assert.equal(readArchivePage({ archive: null }), null);
  const page = readArchivePage({ archive: { entries: [row], nextBefore: 21 } })!;
  assert.equal(nextArchiveCursor(page, 20), 21, "backfill can move to a higher sequence");
  assert.equal(nextArchiveCursor(page, 21), null, "same cursor cannot make progress");
  assert.equal(nextArchiveCursor({ ...page, nextBefore: -1 }, 20), null);
});

test("archive pages preserve real messages and safe attachment placeholders", () => {
  const turns = archiveHistoryTurns({
    nextBefore: null,
    entries: [
      row,
      { ...row, id: "spoken:0" },
      { ...row, id: "quick:0" },
      { ...row, id: "tool", fact: { kind: "tool", callId: "c", label: "Search" } },
      { ...row, id: "approval", fact: { kind: "approval", interactionId: "i" } },
      { ...row, id: "attachment", legacyIndex: null, fact: { kind: "message", role: "user", text: "", references: [{ name: "notes.pdf" }] } },
    ],
  });
  assert.deepEqual(turns.map(({ id, text }) => [id, text]), [
    ["event:6", "again"], ["attachment", "[Attachment: notes.pdf]"],
  ]);
});

test("scrollback matches legacy overlap and same-session replay without dropping repeated text", () => {
  const turns = archiveHistoryTurns({ entries: [row], nextBefore: null });
  const legacy = { id: "event:6", role: "user", text: "again" } as const;
  const separate = { ...legacy, id: "event:7" };
  assert.deepEqual(newScrollbackTurns([legacy, separate], turns), [separate]);
  assert.deepEqual(newScrollbackTurns(turns, [legacy]), []);
  const event = { type: "delivery.consumed", data: {}, meta: { position: { line: 10, index: 2 } } } as SessionStreamEvent;
  assert.deepEqual(remainingScrollback(turns, [event], "session"), []);
  assert.deepEqual(remainingScrollback(turns, [event], "replacement"), turns);
});
