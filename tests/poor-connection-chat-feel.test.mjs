import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

register("./mobile-ts-resolve.mjs", pathToFileURL("./tests/"));

const {
  QUICK_CONNECTING_LABEL,
  QUICK_STILL_CONNECTING_LABEL,
  QUICK_CONNECTING_LATE_MS,
  scheduleConnectingLateLabel,
} = await import("../lib/chat/quick-path-ui.ts");
const {
  beginConnectingLateWatch,
  cancelConnectingLateWatch,
  noteConnectingFirstSignal,
} = await import("../lib/chat/connecting-late.ts");
const { appendQuickTurnMessages } = await import(
  "../mobile/src/message-projection.ts"
);
const { setWaitingLabel, getWaitingLabel, resetWaitingLabel } = await import(
  "../lib/waiting-label.ts"
);
const { PLANNING_NEXT_MOVES_LABEL } = await import(
  "../lib/stream-thinking-state.ts"
);
const { QUICK_PATH_MODEL_HISTORY_TURNS_SLOW } = await import(
  "../lib/pearl-lane.ts"
);

test("quick-path-ui exports connecting labels and 7s late constant", () => {
  assert.equal(QUICK_CONNECTING_LABEL, "Thinking…");
  assert.equal(QUICK_STILL_CONNECTING_LABEL, "Still connecting…");
  assert.equal(QUICK_CONNECTING_LATE_MS, 7000);
  assert.equal(QUICK_PATH_MODEL_HISTORY_TURNS_SLOW, 12);
});

test("appendQuickTurnMessages shows waiting row before first bytes", () => {
  const projected = appendQuickTurnMessages(
    [],
    [{ id: "q1", role: "user", text: "hi" }],
    "",
    "",
    QUICK_CONNECTING_LABEL,
  );
  assert.equal(projected.length, 2);
  assert.equal(projected[0].role, "user");
  assert.equal(projected[1].role, "assistant");
  assert.equal(projected[1].content[0].text, QUICK_CONNECTING_LABEL);
  assert.equal(projected[1].status?.type, "running");
  assert.equal(projected[1].metadata?.custom?.waiting, true);
});

test("appendQuickTurnMessages prefers streaming text over waiting label", () => {
  const projected = appendQuickTurnMessages(
    [],
    [{ id: "q1", role: "user", text: "hi" }],
    "Hello",
    "",
    QUICK_STILL_CONNECTING_LABEL,
  );
  assert.equal(projected.length, 2);
  assert.equal(projected[1].content[0].text, "Hello");
  assert.notEqual(projected[1].metadata?.custom?.waiting, true);
});

test("appendQuickTurnMessages prefers tool status over waiting label", () => {
  const projected = appendQuickTurnMessages(
    [],
    [{ id: "q1", role: "user", text: "hi" }],
    "",
    "Searching…",
    QUICK_CONNECTING_LABEL,
  );
  assert.equal(projected.length, 2);
  assert.equal(projected[1].content[0].text, "Searching…");
});

test("scheduleConnectingLateLabel fires after delay and cancel stops it", async () => {
  let fired = 0;
  const cancel = scheduleConnectingLateLabel(() => {
    fired += 1;
  }, 20);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(fired, 0);
  cancel();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(fired, 0);

  const cancel2 = scheduleConnectingLateLabel(() => {
    fired += 1;
  }, 15);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(fired, 1);
  cancel2();
});

test("connecting-late watch upgrades opaque labels and clears on first signal", async () => {
  resetWaitingLabel();
  setWaitingLabel(PLANNING_NEXT_MOVES_LABEL);
  beginConnectingLateWatch(undefined, 15);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(getWaitingLabel(), QUICK_STILL_CONNECTING_LABEL);

  resetWaitingLabel();
  setWaitingLabel(PLANNING_NEXT_MOVES_LABEL);
  beginConnectingLateWatch(undefined, 30);
  noteConnectingFirstSignal();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(getWaitingLabel(), PLANNING_NEXT_MOVES_LABEL);
  cancelConnectingLateWatch();
});

test("connecting-late watch does not override concrete mail/calendar labels", async () => {
  resetWaitingLabel();
  setWaitingLabel("Checking your mail");
  beginConnectingLateWatch(undefined, 15);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(getWaitingLabel(), "Checking your mail");
  cancelConnectingLateWatch();
});

test("noteConnectingFirstSignal clears Still connecting… even after late timer fired", async () => {
  const sessionA = { id: "chat-a" };
  const sessionB = { id: "chat-b" };
  setWaitingLabel(PLANNING_NEXT_MOVES_LABEL, sessionA);
  setWaitingLabel(PLANNING_NEXT_MOVES_LABEL, sessionB);

  beginConnectingLateWatch(undefined, 15, sessionA);
  beginConnectingLateWatch(undefined, 15, sessionB);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(getWaitingLabel(sessionA), QUICK_STILL_CONNECTING_LABEL);
  assert.equal(getWaitingLabel(sessionB), QUICK_STILL_CONNECTING_LABEL);

  // First signal on A clears A without affecting B.
  noteConnectingFirstSignal(sessionA);
  assert.equal(getWaitingLabel(sessionA), PLANNING_NEXT_MOVES_LABEL);
  assert.equal(getWaitingLabel(sessionB), QUICK_STILL_CONNECTING_LABEL);

  cancelConnectingLateWatch(sessionA);
  cancelConnectingLateWatch(sessionB);
});
