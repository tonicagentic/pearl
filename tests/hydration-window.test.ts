import assert from "node:assert/strict";
import { test } from "node:test";
import { conversationOf, SessionStore, type SessionStreamEvent } from "eve/client";
import { preferRenderableHydration } from "../lib/chat/hydration-prefix.ts";
import {
  attachSessionStarted,
  projectChatWindow,
  selectTurnAlignedWindow,
  type IndexedSessionEvent,
} from "../lib/chat/hydration-window.ts";

function event(
  type: string,
  line: number,
  index: number,
  data: Record<string, unknown>,
  endOfLine = true,
): SessionStreamEvent {
  return {
    type,
    data,
    meta: {
      position: { line, index },
      endOfLine,
    },
  } as unknown as SessionStreamEvent;
}

function row(eventIndex: number, entry: SessionStreamEvent): IndexedSessionEvent {
  return { eventIndex, event: entry };
}

function turn(id: string, line: number, text: string): SessionStreamEvent[] {
  return [
    event("delivery.admitted", line, 0, { deliveryId: `d-${id}` }, false),
    event("delivery.consumed", line, 1, {
      deliveryId: `d-${id}`,
      turnId: id,
      parts: [{ kind: "text", text }],
    }, false),
    event("turn.started", line, 2, {
      turnId: id,
      follows: null,
      cause: { deliveryId: `d-${id}` },
    }),
    event("content.completed", line + 1, 0, {
      kind: "text",
      phase: "reply",
      partId: `p-${id}`,
      value: `reply ${text}`,
    }),
    event("turn.settled", line + 2, 0, {
      turnId: id,
      outcome: "completed",
      reply: [`p-${id}`],
    }),
  ];
}

test("replacement sessions own their stream positions even when turn IDs restart", () => {
  const events = [
    event("session.started", 0, 0, {}),
    ...turn("t1", 1, "old"),
    ...turn("t2", 10, "also old"),
    event("session.started", 0, 0, {}),
    ...turn("t1", 4, "new"),
  ];
  const session = { sessionId: "new", streamIndex: 7 };
  const result = projectChatWindow(events.map((e, i) => row(i, e)), session);
  const store = new SessionStore({
    baseUrl: "https://example.invalid", initialEvents: result.events, initialSession: session,
  });
  assert.equal(store.snapshot.session?.streamIndex, 7);
  assert.match(JSON.stringify(store.snapshot.messages), /"new"/);
  assert.doesNotMatch(JSON.stringify(store.snapshot.messages), /old/);
  assert.ok(result.archive.some(t => t.text === "also old"));
});

test("a partial oversized turn still paints the only saved reply without skipping lines", () => {
  const result = projectChatWindow([
    row(0, event("session.started", 0, 0, {})),
    row(2200, event("content.completed", 2200, 0, {
      kind: "text", phase: "reply", runId: "r", partId: "p", value: "last reply",
    })),
    row(2201, event("turn.settled", 2201, 0, { turnId: "t", outcome: "completed", reply: ["p"] })),
  ], { sessionId: "s", streamIndex: 2202 });
  assert.deepEqual(result.archive, [{ id: "event:2200", role: "assistant", text: "last reply" }]);
  assert.ok(result.streamIndex <= 1);
});

test("a new binding with no events never revives the previous open question", () => {
  const old = [event("session.started", 0, 0, {}), ...turn("t", 1, "old"),
    event("interaction.opened", 4, 0, { interactionId: "question" })];
  const rows = old.map((e, i) => row(i, e));
  for (const session of [
    { sessionId: "new", streamIndex: 0, _archiveStart: rows.length },
    { sessionId: "new", streamIndex: 0 },
    undefined,
  ]) {
    const result = projectChatWindow(rows, session);
    assert.deepEqual(result.events, []);
    assert.equal(result.streamIndex, 0);
    assert.equal(result.replayThrough, 0);
    assert.deepEqual(result.archive.map(t => t.text), ["old", "reply old"]);
  }
  const legacy = projectChatWindow(rows.slice(1), { sessionId: "legacy", streamIndex: 5 });
  assert.deepEqual(legacy.events, []);
  assert.equal(legacy.replayThrough, 5);
  assert.deepEqual(legacy.replayIds, {});
});

test("a real projected reply and a repaired admission are rendered only once", () => {
  const events = [
    event("session.started", 0, 0, {}),
    event("turn.started", 1, 0, { turnId: "t", follows: null, cause: { deliveryId: "d" } }, false),
    event("delivery.consumed", 1, 1, { deliveryId: "d", turnId: "t", parts: [{ kind: "text", text: "hi" }] }),
    event("model.requested", 2, 0, { owner: { turnId: "t" }, runId: "r" }),
    event("model.started", 3, 0, { runId: "r", attempt: 0, modelId: "test" }),
    event("content.completed", 4, 0, { runId: "r", kind: "text", phase: "reply", partId: "p", value: "hello" }),
    event("model.settled", 5, 0, { runId: "r", outcome: "completed", finishReason: "stop" }),
    event("turn.settled", 6, 0, { turnId: "t", outcome: "completed", reply: ["p"] }),
  ];
  const rows = events.map((e, i) => row(i, e));
  const result = projectChatWindow(rows, { sessionId: "s", streamIndex: 7 });
  assert.equal(result.streamIndex, 7);
  assert.deepEqual(result.archive, []);
  assert.deepEqual(result.transcript.map(t => t.text), ["hi", "hello"]);
  assert.equal(conversationOf(result.events).messages.length, 2);
  assert.equal(result.eventIndices[2], null);
  for (const damaged of [rows.filter(r => r.eventIndex !== 4), rows.filter(r => r.eventIndex !== 1)]) {
    const fallback = projectChatWindow(damaged, { sessionId: "s", streamIndex: 7 });
    assert.equal(fallback.streamIndex, 0);
    assert.deepEqual(fallback.archive.map(t => t.text), ["hi", "hello"]);
    assert.equal(fallback.replayThrough, 7);
  }
});

test("turn window keeps the latest turns and reports older ones", () => {
  const rows: IndexedSessionEvent[] = [];
  let line = 1;
  let index = 0;
  for (let n = 0; n < 30; n += 1) {
    for (const entry of turn(`t${n}`, line, `message ${n}`)) {
      rows.push(row(index, entry));
      index += 1;
    }
    line += 3;
  }
  const window = selectTurnAlignedWindow(rows, { turnLimit: 24 });
  assert.equal(window.hasOlder, true);
  assert.equal(
    window.rows.filter((entry) => entry.event.type === "turn.started").length,
    24,
  );
  assert.equal(window.rows[0]?.event.type, "delivery.admitted");
  const attached = attachSessionStarted(
    window.rows,
    row(0, event("session.started", 0, 0, {})),
    window.hasOlder,
  );
  assert.equal(attached.rows[0]?.event.type, "session.started");
  assert.equal(attached.hydratedFromIndex, window.rows[0]?.eventIndex);
  assert.equal(attached.hasOlder, true);
});

test("a hole in front of the recent text hydrates the tail, not an empty prefix", () => {
  const started = event("session.started", 0, 0, {});
  const stray = event("usage.recorded", 1, 0, { kind: "model" });
  const visible = turn("turn_9", 40, "learning basketball");
  const events = [started, stray, ...visible];
  const hydrated = preferRenderableHydration(events, {
    sessionId: "sess_ball",
    streamIndex: 80,
  });
  assert.equal(hydrated.events[0]?.type, "session.started");
  assert.equal(
    hydrated.events.some(
      (entry) =>
        entry.type === "delivery.consumed" &&
        JSON.stringify(entry.data).includes("learning basketball"),
    ),
    true,
  );
  assert.ok((hydrated.streamIndex ?? 0) >= 42);

  const store = new SessionStore({
    baseUrl: "https://pearl.diy",
    initialEvents: hydrated.events,
    initialSession: {
      sessionId: "sess_ball",
      streamIndex: hydrated.streamIndex ?? 0,
    },
  });
  const text = store.snapshot.messages
    .flatMap((message) => message.parts ?? [])
    .map((part) => ("text" in part && typeof part.text === "string" ? part.text : ""))
    .join("\n");
  assert.match(text, /learning basketball/);
  assert.ok((store.snapshot.session?.streamIndex ?? 0) >= 42);

  const again = preferRenderableHydration(hydrated.events, {
    sessionId: "sess_ball",
    streamIndex: hydrated.streamIndex ?? 0,
  });
  assert.equal(
    again.events.some((entry) => JSON.stringify(entry.data).includes("learning basketball")),
    true,
  );
  assert.ok((again.streamIndex ?? 0) >= 42);

  const gappedPage = conversationOf([stray, ...visible]);
  const gappedText = gappedPage.messages
    .flatMap((message) => message.parts)
    .map((part) => ("text" in part && typeof part.text === "string" ? part.text : ""))
    .join("\n");
  assert.match(gappedText, /learning basketball/);

  const page = conversationOf(visible);
  const pageText = page.messages
    .flatMap((message) => message.parts)
    .map((part) => ("text" in part && typeof part.text === "string" ? part.text : ""))
    .join("\n");
  assert.match(pageText, /learning basketball/);
});
