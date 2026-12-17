import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionStreamEvent } from "eve/client";
import { createStreamWriter } from "../lib/chat/stream-writer.ts";
import { confirmsBatch, mergeTranscript, reconcileBatch, remainingArchive } from "../lib/chat/transcript.ts";

function event(line: number, endOfLine = true, index = 0): SessionStreamEvent {
  return {
    type: "content.completed",
    data: { kind: "text", phase: "reply", value: `reply ${line}`, partId: `part${line}` },
    meta: { endOfLine, position: { line, index } },
  } as SessionStreamEvent;
}

test("a rejected flush stays ahead of a queued finish; late acknowledgements write no duplicates", async () => {
  const writes: number[][] = [];
  const writer = createStreamWriter({
    nextIndex: 500, sessionId: "s", seedLength: 2, replayThrough: 10,
    save: async input => {
      writes.push(input.events.map(row => row.eventIndex));
      assert.equal(input.expectedNextIndex, 500);
      if (writes.length === 1) throw new Error("response lost");
    },
  });
  writer.receive(event(9));
  writer.receive(event(10, false));
  writer.discardLine();
  writer.receive(event(10, false));
  writer.receive(event(10, true, 1));
  const first = writer.flush("chat", { sessionId: "s", streamIndex: 11 });
  writer.receive(event(11));
  const second = writer.flush("chat", { sessionId: "s", streamIndex: 12 });
  await assert.rejects(first);
  assert.equal((await second).confirmed, 503);
  await writer.flush("chat", { sessionId: "s", streamIndex: 12 });
  assert.deepEqual(writes, [[500, 501], [500, 501, 502]]);
  assert.deepEqual(writer.transcript.map(t => t.id), ["event:500", "event:501", "event:502"]);
});

test("only the exact archived row under the right handle confirms a conflict", () => {
  const session = { sessionId: "s", streamIndex: 2 };
  const batch = [{ event: event(1), eventIndex: 24 }];
  const fresh = { session, events: [event(1)], eventIndices: [24] };
  assert.ok(confirmsBatch(fresh, batch, session));
  assert.ok(!confirmsBatch({ ...fresh, eventIndices: [25] }, batch, session));
  assert.ok(!confirmsBatch({ ...fresh, events: [event(0)] }, batch, session));
  assert.ok(!confirmsBatch(fresh, batch, { ...session, sessionId: "expired" }));
});

test("different flush sizes can reconcile only an identical, closed prefix", () => {
  const session = { sessionId: "s", streamIndex: 4 };
  const batch = [1, 2, 3].map(line => ({ event: event(line), eventIndex: line + 23 }));
  const fresh = { session: { ...session, streamIndex: 2 }, nextEventIndex: 25,
    events: [event(1)], eventIndices: [24] };
  assert.deepEqual(reconcileBatch(fresh, batch, session), batch.slice(1));
  assert.equal(reconcileBatch({ ...fresh, events: [event(0)] }, batch, session), null);
  assert.equal(reconcileBatch({ ...fresh, nextEventIndex: 26 }, batch, session), null);
  assert.equal(reconcileBatch(fresh, batch, { ...session, sessionId: "old" }), null);
  assert.equal(reconcileBatch(fresh, batch, undefined), null);
  assert.equal(reconcileBatch({ ...fresh, session }, batch, session), null);
});

test("bind and inbox-only changes serialize without committing a torn line", async () => {
  const writes: unknown[] = [];
  const writer = createStreamWriter({
    nextIndex: 42, sessionId: "old", seedLength: 0, replayThrough: 0,
    save: async ({ expectedSessionId, expectedNextIndex, events, session }) => {
      writes.push([expectedSessionId, expectedNextIndex, events.length, session?.inbox]);
    },
  });
  const cursor = { sessionId: "new", streamIndex: 0, inbox: "first" };
  writer.receive(event(0, false));
  await writer.flush("chat", cursor);
  await writer.flush("chat", { ...cursor, inbox: "second" });
  await writer.flush("chat", { ...cursor, inbox: "second" });
  writer.discardLine();
  writer.receive(event(0));
  await writer.flush("chat", { ...cursor, streamIndex: 1, inbox: "second" });
  assert.deepEqual(writes, [
    ["old", 42, 0, "first"], ["new", 42, 0, "second"], ["new", 42, 1, "second"],
  ]);
});

test("previous pages and restored turns deduplicate by receipt, not by repeated text", () => {
  const a = { id: "event:2", role: "user" as const, text: "yes" };
  const b = { ...a, id: "event:6" };
  const imported = { type: "delivery.consumed", data: { history: [a] } } as unknown as SessionStreamEvent;
  const turns = mergeTranscript([a], [a, b]);
  assert.deepEqual(remainingArchive(turns, []), [a, b]);
  assert.deepEqual(remainingArchive(turns, [imported]), [b]);
  assert.deepEqual(remainingArchive(turns, [event(2)], { "2:0:content.completed": b.id }), [a]);
});
