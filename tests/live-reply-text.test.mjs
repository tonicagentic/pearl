import assert from "node:assert/strict";
import { test } from "node:test";

import {
  __resetLiveReplyTextForTests,
  clearLiveReplyText,
  getLiveReplyParts,
  getLiveReplyVersion,
  pushLiveReplyDelta,
  reconcileLiveReplyWithSnapshot,
} from "../mobile/src/live-reply-text.ts";
import { applyLiveReplyOverlay } from "../mobile/src/apply-live-reply.ts";

const session = {};

test("live reply accumulates text deltas ahead of the snapshot", () => {
  __resetLiveReplyTextForTests();
  pushLiveReplyDelta(session, { partId: "t1", kind: "text", delta: "Hello" });
  pushLiveReplyDelta(session, { partId: "t1", delta: " world" });
  assert.deepEqual(getLiveReplyParts(session), [
    { id: "t1", text: "Hello world", turnId: null },
  ]);
  assert.equal(getLiveReplyVersion(session), 2);
});

test("live reply ignores reasoning deltas", () => {
  __resetLiveReplyTextForTests();
  pushLiveReplyDelta(session, {
    partId: "r1",
    kind: "reasoning",
    delta: "thinking",
  });
  assert.deepEqual(getLiveReplyParts(session), []);
});

test("live reply accepts first delta when kind is omitted", () => {
  __resetLiveReplyTextForTests();
  pushLiveReplyDelta(session, { partId: "run_0.0", delta: "**Hi**" });
  pushLiveReplyDelta(session, { partId: "run_0.0", delta: " there" });
  assert.deepEqual(getLiveReplyParts(session), [
    { id: "run_0.0", text: "**Hi** there", turnId: null },
  ]);
});

test("overlay injects text onto the last assistant before the part exists", () => {
  __resetLiveReplyTextForTests();
  pushLiveReplyDelta(session, { partId: "t1", kind: "text", delta: "Hi" });
  const next = applyLiveReplyOverlay(
    [{ role: "user", content: [{ type: "text", text: "Hey" }] }],
    getLiveReplyParts(session),
  );
  assert.equal(next.length, 2);
  assert.equal(next[1]?.role, "assistant");
  assert.deepEqual(next[1]?.content, [
    { type: "text", text: "Hi", id: "t1" },
  ]);
});

test("overlay lengthens an existing text part when live is ahead", () => {
  __resetLiveReplyTextForTests();
  pushLiveReplyDelta(session, { partId: "t1", kind: "text", delta: "Hello there" });
  const next = applyLiveReplyOverlay(
    [
      {
        role: "assistant",
        status: { type: "running" },
        content: [{ type: "text", text: "Hello", id: "t1" }],
      },
    ],
    getLiveReplyParts(session),
  );
  assert.equal(next[0]?.content?.[0]?.text, "Hello there");
});

test("reconcile clears live text once the snapshot catches up", () => {
  __resetLiveReplyTextForTests();
  pushLiveReplyDelta(session, { partId: "t1", kind: "text", delta: "Done" });
  reconcileLiveReplyWithSnapshot(session, [
    {
      role: "assistant",
      parts: [{ type: "text", id: "t1", text: "Done" }],
    },
  ]);
  assert.deepEqual(getLiveReplyParts(session), []);
  clearLiveReplyText(session);
});

test("reconcile clears when snapshot text covers live without matching ids", () => {
  __resetLiveReplyTextForTests();
  pushLiveReplyDelta(session, {
    partId: "run_0.0",
    kind: "text",
    delta: "I'm Launch Bot.",
  });
  reconcileLiveReplyWithSnapshot(session, [
    {
      role: "assistant",
      parts: [{ type: "text", text: "I'm Launch Bot." }],
    },
  ]);
  assert.deepEqual(getLiveReplyParts(session), []);
});
