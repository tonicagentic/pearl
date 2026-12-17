import assert from "node:assert/strict";
import { test } from "node:test";
import { deriveLiveThinkingState } from "../lib/stream-thinking-state.ts";

const progressEvents = [
  {
    type: "call.requested",
    data: { callId: "c1" },
  },
  {
    type: "call.started",
    data: { callId: "c1" },
  },
  {
    type: "call.progress",
    data: { callId: "c1", label: "Searching the web…" },
  },
  {
    type: "call.input",
    data: { callId: "c1", delta: '{"q":"pearl"}', kind: "tool", name: "search" },
  },
] as const;

test("catchingUp shows the current tool while the turn is still running", () => {
  const live = deriveLiveThinkingState({
    events: [...progressEvents],
    parts: [],
    statusType: "running",
  });
  assert.equal(live.phase, "tool");
  assert.equal(live.label, "Searching the web…");

  const catchingUp = deriveLiveThinkingState({
    events: [...progressEvents],
    parts: [],
    statusType: "running",
    catchingUp: true,
  });
  assert.equal(catchingUp.phase, "tool");
  assert.equal(catchingUp.label, "Searching the web…");
});

test("catchingUp stays quiet once the turn is no longer running", () => {
  const settled = deriveLiveThinkingState({
    events: [...progressEvents],
    parts: [],
    statusType: "complete",
    catchingUp: true,
  });
  assert.equal(settled.phase, "idle");
  assert.equal(settled.label, undefined);
});

test("catchingUp still shows Thinking when a running turn has no content", () => {
  const state = deriveLiveThinkingState({
    events: [],
    parts: [],
    statusType: "running",
    catchingUp: true,
    showPreContentFallback: true,
  });
  assert.equal(state.phase, "pre-content");
  assert.equal(state.label, "Thinking");
});

test("catchingUp still yields to person-wait when requires-action", () => {
  const state = deriveLiveThinkingState({
    events: [],
    parts: [],
    statusType: "requires-action",
    personWaitLabel: "Needs your approval",
    catchingUp: true,
  });
  assert.equal(state.phase, "person-wait");
  assert.equal(state.label, "Needs your approval");
});

test("model.retried chrome is suppressed while catching up", () => {
  const events = [{ type: "model.retried", data: { runId: "r1", attempt: 1 } }];
  const live = deriveLiveThinkingState({
    events,
    parts: [],
    statusType: "running",
  });
  assert.equal(live.phase, "retry");

  const catchingUp = deriveLiveThinkingState({
    events,
    parts: [],
    statusType: "running",
    catchingUp: true,
  });
  assert.equal(catchingUp.phase, "idle");
  assert.equal(catchingUp.label, undefined);
});
