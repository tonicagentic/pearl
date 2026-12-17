import assert from "node:assert/strict";
import { createRequire, register } from "node:module";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

register("./mobile-ts-resolve.mjs", pathToFileURL("./tests/"));
const { sendWithRetry } = await import("../mobile/src/send-retry.ts");
const { preparationMessage, preparationTarget, sendRequest } = await import("../mobile/src/chat/send-request.ts");
// An opaque view must come from the same eve package instance as the selectors.
const mobile = createRequire(new URL("../mobile/package.json", import.meta.url));
const { emptySessionView, foldEvents } = await import(mobile.resolve("eve/events"));
const { SessionNotActiveError } = await import(mobile.resolve("eve/client"));
const question = { kind: "question", allowFreeform: true, requestId: "q" };
const replyOptions = {
  eventBaseline: 0,
  answerSource: { sessionId: "session", pending: question },
};

function withRequest(request = question, settled = false) {
  const facts = [
    { type: "interaction.opened", data: { interactionId: "q", subject: { turnId: "t" }, request } },
  ];
  if (settled) facts.push({ type: "interaction.settled", data: { interactionId: "q", outcome: "withdrawn" } });
  return foldEvents(emptySessionView(), facts.map((fact, line) => ({
    ...fact, scope: { turnId: "t" }, meta: { position: { line, index: 0 }, endOfLine: true },
  })));
}

function context(events = []) {
  const calls = [];
  const store = {
    snapshot: { events, session: { sessionId: "session" }, view: emptySessionView() },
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

test("a typed question reply before a session starts goes out as a message", async () => {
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
  }, replyOptions);
  assert.equal(result.outcome, "accepted");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].message, "zone defense");
  assert.equal(sent[0].answers, undefined);
});

test("a live session still sends answers", async () => {
  const ctx = context();
  ctx.store.snapshot.view = withRequest();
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
  ctx.store.snapshot.view = withRequest();
  let n = 0;
  ctx.store.send = async (payload) => {
    n += 1;
    if (n === 1) {
      ctx.store.snapshot.session = undefined;
      throw new Error("Cannot answer before the session starts.");
    }
    assert.equal(payload.message, "zone defense");
    ctx.store.snapshot.events.push({ type: "delivery.consumed", data: { deliveryId: "expected" } });
    return { deliveryId: "expected", sessionId: "session" };
  };
  const result = await sendWithRetry(ctx, {
    answers: [{ interactionId: "q", text: "zone defense" }],
  }, replyOptions);
  assert.equal(result.outcome, "accepted");
  assert.equal(n, 2);
});

test("never replays stale, settled, child-only or cross-session interactions", async () => {
  for (const [view, sessionId] of [
    [emptySessionView(), "session"], [withRequest(question, true), "session"],
    [withRequest(), "replacement"], [withRequest({ kind: "sign-in" }), "session"],
    [withRequest({ kind: "question", options: [{ id: "one" }] }), "session"],
  ]) {
    const ctx = context();
    Object.assign(ctx.store.snapshot, { view, session: { sessionId } });
    const result = await sendWithRetry(ctx, {
      answers: [{ interactionId: "q", text: "zone defense" }],
    }, replyOptions);
    assert.equal(result.outcome, "failed");
    assert.equal(result.uncertain, false);
    assert.deepEqual(ctx.calls, []);
  }
});

test("a missing writer cannot turn decisions, skips, auth, or mixed answers into text", async () => {
  for (const [pending, answer, extra] of [
    [question, { optionId: "skip", text: "skip it" }],
    [question, { text: "  " }],
    [question, { optionId: "yes" }],
    [question, { text: "typed" }, { interactionId: "other", optionId: "approve" }],
    [{ ...question, kind: "approval" }, { text: "looks good" }],
    [{ ...question, kind: "sign-in" }, { text: "sign in" }],
    [{ ...question, allowFreeform: false }, { text: "option label" }],
    [undefined, { text: "no provenance" }],
  ]) {
    const ctx = context();
    ctx.store.snapshot.session = undefined;
    const result = await sendWithRetry(ctx, {
      answers: [{ interactionId: "q", ...answer }, ...(extra ? [extra] : [])],
    }, { eventBaseline: 0, answerSource: { sessionId: "session", pending } });
    assert.equal(result.outcome, "failed");
    assert.deepEqual(ctx.calls, []);
  }
});

test("inactive decisions with explanatory text stop before replacement", async () => {
  for (const kind of ["question", "approval"]) {
    const ctx = context();
    const pending = { ...question, kind, options: [{ id: "cancel" }] };
    ctx.store.snapshot.view = withRequest(pending);
    ctx.recoverDeadSession = () => assert.fail("unexpected replacement");
    ctx.store.send = async () => {
      ctx.calls.push("send");
      throw new SessionNotActiveError();
    };
    const result = await sendWithRetry(ctx, {
      answers: [{ interactionId: "q", optionId: "cancel", text: "later" }],
    }, { eventBaseline: 0, answerSource: { sessionId: "session", pending } });
    assert.equal(result.outcome, "failed");
    assert.equal(result.uncertain, false);
    assert.deepEqual(ctx.calls, ["send"]);
  }
});

test("a dead text question recovers with the original preparation identity and label", async () => {
  const ctx = context();
  const preview = {};
  const sent = [];
  const target = { chatId: "chat", projectId: null, builtinSpecialistKey: null };
  ctx.store.snapshot.view = withRequest();
  ctx.recoverDeadSession = () => {
    ctx.calls.push("recover");
    ctx.store.snapshot.session = undefined;
    return true;
  };
  ctx.store.send = async (input) => {
    const writer = ctx.store.snapshot.session;
    sent.push({
      input, label: preparationMessage(input),
      target: preparationTarget(input, { ...target, session: writer, expectedSessionId: writer?.sessionId ?? null }),
    });
    if (sent.length === 1) throw new SessionNotActiveError();
    return { deliveryId: "d", sessionId: "replacement" };
  };
  const payload = { answers: [{ interactionId: "q", text: "  my reply " }], clientContext: { token: "context" } };
  const result = await sendWithRetry(ctx, payload, { ...replyOptions, requestKey: preview, kind: "job" });
  assert.equal(result.outcome, "accepted");
  assert.deepEqual(ctx.calls, ["recover", "clearPending", "clearRecovery"]);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].input, { message: "my reply", clientContext: payload.clientContext });
  assert.deepEqual(sent[0].target, sent[1].target);
  assert.equal(sent[1].target.expectedSessionId, "session");
  assert.deepEqual(sent.map(({ label }) => label), ["my reply", "my reply"]);
  assert.equal(sendRequest(sent[1].input), sendRequest(preview));
  assert.equal(sendRequest(sent[1].input).kind, "job");
});

test("an inactive writer gets one replacement, preserving the exact attachment payload", async () => {
  const ctx = context();
  const payload = {
    message: [{ type: "file", filename: "photo.png", data: "photo", mediaType: "image/png" }],
    turnPolicy: "queue",
  };
  ctx.store.send = async (input) => {
    ctx.calls.push("send");
    assert.equal(input, payload);
    throw new SessionNotActiveError();
  };
  ctx.recoverDeadSession = () => {
    ctx.calls.push("recover");
    ctx.store.snapshot.session = { sessionId: "replacement" };
    return true;
  };
  assert.equal((await sendWithRetry(ctx, payload)).uncertain, false);
  assert.deepEqual(ctx.calls, ["send", "recover", "send", "clearPending"]);
});

test("session_not_ready retries in place and revalidates the interaction", async () => {
  for (const settled of [false, true]) {
    const ctx = context();
    ctx.store.snapshot.view = withRequest();
    ctx.recoverDeadSession = () => assert.fail("unexpected replacement");
    ctx.store.send = async () => {
      ctx.calls.push("send");
      if (ctx.calls.length === 1) {
        if (settled) ctx.store.snapshot.view = withRequest(question, true);
        throw new SessionNotActiveError({ retryable: true });
      }
      return { deliveryId: "d", sessionId: "session" };
    };
    const result = await sendWithRetry(ctx, {
      answers: [{ interactionId: "q", text: "hello" }],
    }, replyOptions);
    assert.equal(result.outcome, settled ? "failed" : "accepted");
    assert.equal(ctx.calls.filter((call) => call === "send").length, settled ? 1 : 2);
  }
});

test("neither stale inactivity nor a concurrent stream failure permits replay after dispatch", async () => {
  for (const throws of [true, false]) {
    const ctx = context();
    ctx.store.snapshot.error = new SessionNotActiveError();
    ctx.recoverDeadSession = () => assert.fail("unexpected replacement");
    ctx.store.send = async () => {
      ctx.calls.push("send");
      if (throws) {
        ctx.store.snapshot.error = new SessionNotActiveError();
        throw new Error("lost receipt");
      }
    };
    const result = await sendWithRetry(ctx, { message: "hello" });
    assert.equal(result.uncertain, true);
    assert.equal(ctx.calls.filter((call) => call === "send").length, 1);
    assert.ok(!ctx.calls.includes("clearPending"));
  }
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

test("a stale manual retry cannot post an already receipted preview", async () => {
  const ctx = context();
  const options = { requestKey: {}, eventBaseline: 0 };
  const original = await sendWithRetry(ctx, { message: "queued", turnPolicy: "queue" }, options);
  const retried = await sendWithRetry(ctx, { message: "queued" }, options);
  assert.deepEqual(original, retried);
  assert.deepEqual(ctx.calls, ["send", "clearPending", "clearRecovery"]);
});

test("an expired writer discovered on the stream recovers before the first post", async () => {
  const ctx = context();
  ctx.store.snapshot.view = foldEvents(emptySessionView(), [{
    type: "session.ended", data: { outcome: "completed" },
    meta: { position: { line: 0, index: 0 }, endOfLine: true },
  }]);
  ctx.recoverDeadSession = () => {
    ctx.calls.push("recover");
    Object.assign(ctx.store.snapshot, { session: undefined, view: emptySessionView() });
    return true;
  };
  const result = await sendWithRetry(ctx, { message: "typed" });
  assert.equal(result.outcome, "accepted");
  assert.deepEqual(ctx.calls, ["recover", "send", "clearPending", "clearRecovery"]);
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
