import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

register("./mobile-ts-resolve.mjs", pathToFileURL("./tests/"));
const { sendWithRetry } = await import("../mobile/src/send-retry.ts");

function context(events = []) {
  const calls = [];
  const store = {
    snapshot: { events, session: { sessionId: "session" } },
    send: async () => {
      calls.push("send");
      return { deliveryId: "expected", sessionId: "session" };
    },
    resume: async () => { calls.push("resume"); },
  };
  return {
    calls,
    store,
    wasSendPrepared: () => true,
    recoverDeadSession: () => false,
    clearSessionRecovery: () => calls.push("clearRecovery"),
    clearPendingMessage: () => calls.push("clearPending"),
    offline: false,
    gate: { block: null, getBlock: () => null, refresh: async () => {} },
  };
}

test("neither capped nor offline follow-ups are sent or scheduled for later", async () => {
  for (const reason of ["billing", "offline"]) {
    const ctx = context();
    ctx.gate.getBlock = () => reason;
    const result = await sendWithRetry(ctx, { message: "draft", turnPolicy: "queue" });
    assert.equal(result.blocked, true);
    assert.deepEqual(ctx.calls, []);
  }
});

test("answers before a session starts go out as a message", async () => {
  const ctx = context();
  ctx.store.snapshot.session = undefined;
  const sent = [];
  ctx.store.send = async (payload) => {
    sent.push(payload);
    ctx.store.snapshot.events.push({ type: "delivery.consumed", data: { deliveryId: "expected" } });
    return { deliveryId: "expected", sessionId: "next" };
  };
  const result = await sendWithRetry(ctx, {
    answers: [{ interactionId: "q", text: "zone defense" }],
  });
  assert.equal(result.outcome, "accepted");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message, "zone defense");
  assert.equal(sent[0].answers, undefined);
});

test("a live session still sends answers", async () => {
  const ctx = context();
  const sent = [];
  ctx.store.send = async (payload) => {
    sent.push(payload);
    ctx.store.snapshot.events.push({ type: "delivery.consumed", data: { deliveryId: "expected" } });
    return { deliveryId: "expected", sessionId: "session" };
  };
  const result = await sendWithRetry(ctx, {
    answers: [{ interactionId: "q", text: "zone defense" }],
  });
  assert.equal(result.outcome, "accepted");
  assert.deepEqual(sent[0].answers, [{ interactionId: "q", text: "zone defense" }]);
  assert.equal(sent[0].message, undefined);
});

test("the session-not-started error retries once as a message", async () => {
  const ctx = context();
  let n = 0;
  ctx.store.send = async (payload) => {
    n += 1;
    if (n === 1) throw new Error("Cannot answer before the session starts.");
    assert.equal(payload.message, "zone defense");
    ctx.store.snapshot.events.push({ type: "delivery.consumed", data: { deliveryId: "expected" } });
    return { deliveryId: "expected", sessionId: "session" };
  };
  const result = await sendWithRetry(ctx, {
    answers: [{ interactionId: "q", text: "zone defense" }],
  });
  assert.equal(result.outcome, "accepted");
  assert.equal(n, 2);
});

test("queued receipts are accepted immediately, without waiting for the prior turn", async () => {
  const ctx = context();
  let receipt;
  const result = await sendWithRetry(ctx, { message: "follow-up", turnPolicy: "queue" }, {
    eventBaseline: 0,
    onAccepted: (value) => { receipt = value; },
  });
  assert.deepEqual(receipt, { sessionId: "session", deliveryId: "expected" });
  assert.deepEqual(result, { outcome: "accepted", deliveryId: "expected" });
  assert.deepEqual(ctx.calls, ["send", "clearPending", "clearRecovery"]);
});

test("capture receipt before catch-up and confirm only that delivery", async () => {
  const ctx = context([{ type: "delivery.consumed", data: { deliveryId: "other" } }]);
  let receipt;
  let resolved = false;
  const sending = sendWithRetry(ctx, { message: "follow-up" }, {
    eventBaseline: 0,
    onAccepted: (value) => { receipt = value; },
  }).then((result) => { resolved = true; return result; });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(receipt, { sessionId: "session", deliveryId: "expected" });
  assert.equal(resolved, false, "another delivery must not confirm this send");
  ctx.store.snapshot.events.push({ type: "delivery.consumed", data: { deliveryId: "expected" } });
  assert.deepEqual(await sending, { outcome: "accepted", deliveryId: "expected" });
  assert.equal(ctx.calls.includes("resume"), false);
});
