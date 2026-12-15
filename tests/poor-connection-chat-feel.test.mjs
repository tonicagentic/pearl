import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

register("./mobile-ts-resolve.mjs", pathToFileURL("./tests/"));

const {
  CONNECTING_LABEL,
  STILL_CONNECTING_LABEL,
  CONNECTING_LATE_MS,
  scheduleConnectingLateLabel,
} = await import("../lib/chat/connecting-labels.ts");
const {
  beginConnectingLateWatch,
  cancelConnectingLateWatch,
  noteConnectingFirstSignal,
} = await import("../lib/chat/connecting-late.ts");
const { overlayHistory, historyPendingImport } = await import(
  "../mobile/src/message-projection.ts"
);
const { setWaitingLabel, getWaitingLabel, resetWaitingLabel } = await import(
  "../lib/waiting-label.ts"
);
const { PLANNING_NEXT_MOVES_LABEL } = await import(
  "../lib/stream-thinking-state.ts"
);

test("connecting labels use a seven-second delay", () => {
  assert.equal(CONNECTING_LABEL, "Thinking…");
  assert.equal(STILL_CONNECTING_LABEL, "Still connecting…");
  assert.equal(CONNECTING_LATE_MS, 7000);
});

test("slow imports never replace optimistic, tool or live text with old replies", () => {
  const old = { id: "quick:c:1", role: "assistant", text: "Prior reply" };
  const user = { role: "user", content: "Follow-up" };
  for (const content of [CONNECTING_LABEL, "Searching…", "Hello"]) {
    const reply = { role: "assistant", content };
    const live = [user, reply];
    const projected = overlayHistory(live, historyPendingImport([old, old], []), 0);
    assert.equal(projected.length, 3);
    assert.equal(projected[0].content[0].text, old.text);
    assert.equal(projected[1], user);
    assert.equal(projected[2], reply);
    const imported = [{ metadata: { historyId: old.id } }];
    assert.equal(overlayHistory(live, historyPendingImport([old], imported), 0), live);
  }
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
  assert.equal(getWaitingLabel(), STILL_CONNECTING_LABEL);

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
  assert.equal(getWaitingLabel(sessionA), STILL_CONNECTING_LABEL);
  assert.equal(getWaitingLabel(sessionB), STILL_CONNECTING_LABEL);

  // First signal on A clears A without affecting B.
  noteConnectingFirstSignal(sessionA);
  assert.equal(getWaitingLabel(sessionA), PLANNING_NEXT_MOVES_LABEL);
  assert.equal(getWaitingLabel(sessionB), STILL_CONNECTING_LABEL);

  cancelConnectingLateWatch(sessionA);
  cancelConnectingLateWatch(sessionB);
});
