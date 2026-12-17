import assert from "node:assert/strict";
import { test } from "node:test";
import { conversationOf, SessionStore, type SessionStreamEvent } from "eve/client";
import { preferRenderableHydration } from "../lib/chat/hydration-prefix.ts";
import {
  attachSessionStarted,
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
