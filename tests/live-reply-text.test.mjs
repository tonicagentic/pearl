import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clearLiveReplyText,
  getLiveReplyParts,
  getLiveReplyVersion,
  pushLiveReplyDelta,
  reconcileLiveReplyWithSnapshot,
} from "../mobile/src/live-reply-text.ts";
import { applyLiveReplyOverlay } from "../mobile/src/apply-live-reply.ts";

test("live reply accumulates text deltas ahead of the snapshot", () => {
  const store = {};
  pushLiveReplyDelta(store, { partId: "t1", kind: "text", delta: "Hello" });
  pushLiveReplyDelta(store, { partId: "t1", delta: " world" });
  assert.deepEqual(getLiveReplyParts(store), [{ id: "t1", text: "Hello world", turnId: null }]);
  assert.equal(getLiveReplyVersion(store), 2);
});

test("live reply ignores reasoning deltas", () => {
  const store = {};
  pushLiveReplyDelta(store, { partId: "r1", kind: "reasoning", delta: "thinking" });
  assert.deepEqual(getLiveReplyParts(store), []);
});

test("live reply accepts first delta when kind is omitted", () => {
  const store = {};
  pushLiveReplyDelta(store, { partId: "run_0.0", delta: "**Hi**" });
  pushLiveReplyDelta(store, { partId: "run_0.0", delta: " there" });
  assert.deepEqual(getLiveReplyParts(store), [
    { id: "run_0.0", text: "**Hi** there", turnId: null },
  ]);
});

test("overlay injects text onto the last assistant before the part exists", () => {
  const store = {};
  pushLiveReplyDelta(store, { partId: "t1", kind: "text", delta: "Hi" });
  const next = applyLiveReplyOverlay([
    { role: "user", content: [{ type: "text", text: "Hey" }] },
  ], getLiveReplyParts(store));
  assert.equal(next.length, 2);
  assert.equal(next[1]?.role, "assistant");
  assert.deepEqual(next[1]?.content, [
    { type: "text", text: "Hi", id: "t1" },
  ]);
});

test("overlay lengthens an existing text part when live is ahead", () => {
  const store = {};
  pushLiveReplyDelta(store, { partId: "t1", kind: "text", delta: "Hello there" });
  const next = applyLiveReplyOverlay([
    {
      role: "assistant",
      status: { type: "running" },
      content: [{ type: "text", text: "Hello", id: "t1" }],
    },
  ], getLiveReplyParts(store));
  assert.equal(next[0]?.content?.[0]?.text, "Hello there");
});

test("reconcile retires the overlay but preserves the prefix for the next delta", () => {
  const store = {};
  pushLiveReplyDelta(store, { partId: "t1", kind: "text", delta: "Done" });
  reconcileLiveReplyWithSnapshot(store, [
    {
      role: "assistant",
      parts: [{ type: "text", id: "t1", text: "Done" }],
    },
  ]);
  assert.deepEqual(getLiveReplyParts(store), []);
  pushLiveReplyDelta(store, { partId: "t1", delta: "!" });
  assert.equal(getLiveReplyParts(store)[0]?.text, "Done!");
  clearLiveReplyText(store);
  assert.deepEqual(getLiveReplyParts(store), []);
});

test("reconcile clears when snapshot text covers live without matching ids", () => {
  const store = {};
  pushLiveReplyDelta(store, { partId: "run_0.0", kind: "text", delta: "I'm Launch Bot." });
  reconcileLiveReplyWithSnapshot(store, [
    {
      role: "assistant",
      parts: [{ type: "text", text: "I'm Launch Bot." }],
    },
  ]);
  assert.deepEqual(getLiveReplyParts(store), []);
});
