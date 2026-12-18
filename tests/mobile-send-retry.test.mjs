import assert from "node:assert/strict";
import { createRequire, register } from "node:module";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

register("./mobile-ts-resolve.mjs", pathToFileURL("./tests/"));
const { sendWithRetry } = await import("../mobile/src/send-retry.ts");
const { interruptedRequest, reviewDraft, inactiveWriter } = await import("../mobile/src/chat/session-recovery.ts");
const { preparationMessage, preparationTarget, sendRequest } = await import("../mobile/src/chat/send-request.ts");
// An opaque view must come from the same eve package instance as the selectors.
const mobile = createRequire(new URL("../mobile/package.json", import.meta.url));
const { emptySessionView, foldEvents } = await import(mobile.resolve("eve/events"));
const { SessionNotActiveError, SessionStore } = await import(mobile.resolve("eve/client"));
const { getPendingApprovals, hasPendingAction, pendingForChild, pendingWaitKind, toThreadMessages } =
  await import("../mobile/src/message-projection.ts");
const { oldestTextOnlyQuestion } = await import("../mobile/src/composer-hitl.ts");
const { asStreamEvents, minimalByType } =
  await import("../mobile/src/chat/stream-event-fixtures.ts");
const { eventsMayChangeWait } = await import("../mobile/src/chat/presence-sync.ts");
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
    snapshot: { events, messages: [], session: { sessionId: "session" }, view: emptySessionView() },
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

function goalSnapshot(count, extra = []) {
  const ids = Array.from({ length: count }, (_, i) => `goal-${i}`);
  const events = asStreamEvents([
    ...["session.started", "delivery.admitted", "delivery.consumed", "turn.started",
      "model.requested", "model.started"].map(type => minimalByType[type]),
    ...ids.map(callId => ({
      ...minimalByType["call.requested"],
      data: { ...minimalByType["call.requested"].data, callId,
        capability: { kind: "tool", name: "create_goal" }, input: { title: callId } },
    })),
    minimalByType["model.settled"],
    ...ids.map(callId => ({
      ...minimalByType["interaction.opened"],
      data: { interactionId: `ask-${callId}`, subject: { callId },
        request: { kind: "approval", display: "confirmation", prompt: `Save this goal?\n${callId}`,
          options: [{ id: "approve", label: "Approve" }, { id: "deny", label: "Deny" }] } },
    })),
    minimalByType["turn.paused"],
    ...extra,
  ]);
  return new SessionStore({ baseUrl: "https://example.test", initialEvents: events,
    initialSession: { sessionId: "session", streamIndex: events.length } }).snapshot;
}

const submitted = {
  type: "response.submitted",
  data: { responseId: "r", deliveryId: "answer", interactionId: "ask-goal-0", value: { optionId: "approve" } },
};

test("review offers only unanswered goals not found on the saved list, without old approval data", () => {
  const before = goalSnapshot(4, [submitted]);
  const request = interruptedRequest(before);
  assert.deepEqual(request, { goalTitles: ["goal-1", "goal-2", "goal-3"] });
  const draft = reviewDraft(request, [{ title: " GOAL-2 " }]);
  assert.match(draft, /fresh approval/);
  assert.match(draft, /goal-1.*goal-3/);
  assert.doesNotMatch(draft, /goal-0|goal-2|ask-|interactionId|optionId/);
  assert.equal(reviewDraft(request, request.goalTitles.map(title => ({ title }))), null);
  assert.equal(inactiveWriter(before), false);
  assert.equal(inactiveWriter({ ...before, error: new SessionNotActiveError({ retryable: true }) }), false);
  assert.equal(inactiveWriter({ ...before, error: new SessionNotActiveError() }), true);
  assert.equal(inactiveWriter(goalSnapshot(1, [minimalByType["session.ended"]])), true);
});

test("four parallel goals: a submitted but still open decision yields to the next goal", async () => {
  const before = goalSnapshot(4);
  const after = goalSnapshot(4, [submitted, { type: "response.admitted", data: { responseId: "r" } }]);
  assert.equal(getPendingApprovals(before)[0].requestId, "ask-goal-0");
  const pending = getPendingApprovals(after);
  assert.deepEqual(pending.map(p => p.requestId), ["ask-goal-1", "ask-goal-2", "ask-goal-3"]);
  const ctx = context();
  ctx.store.snapshot = after;
  const sent = [];
  ctx.store.send = async ({ answers }) => {
    sent.push(...answers);
    return { deliveryId: "d", sessionId: "session" };
  };
  for (const item of [getPendingApprovals(before)[0], pending[0]]) {
    await sendWithRetry(ctx, { answers: [{ interactionId: item.requestId, optionId: "deny" }] },
      { eventBaseline: 0, answerSource: { sessionId: "session", pending: item } });
  }
  assert.deepEqual(sent, [{ interactionId: "ask-goal-1", optionId: "deny" }]);
});

test("an answer changes the cached row and presence before interaction.settled", () => {
  const before = goalSnapshot(1);
  const after = goalSnapshot(1, [submitted]);
  const scope = {};
  assert.equal(toThreadMessages(before, { scope }).at(-1).status.type, "requires-action");
  const row = toThreadMessages(after, { scope }).at(-1);
  assert.notEqual(row.status.type, "requires-action");
  assert.equal(row.content.find(p => p.type === "tool-call").approval, undefined);
  assert.equal(hasPendingAction(after), false);
  assert.equal(pendingWaitKind(after), null);
  assert.equal(eventsMayChangeWait(before.events, after.events), true);
  const reopened = goalSnapshot(1, [submitted,
    { type: "response.settled", data: { responseId: "r", outcome: "refused" } }]);
  assert.equal(getPendingApprovals(reopened).length, 1);
  assert.equal(toThreadMessages(reopened, { scope }).at(-1).status.type, "requires-action");
});

test("only the current writer's requests are actionable, even with stale or missing message parts", () => {
  const before = goalSnapshot(1);
  const answered = goalSnapshot(1, [submitted]);
  for (const snapshot of [
    { ...before, session: undefined },
    { ...before, view: emptySessionView() },
    { ...answered, messages: before.messages },
  ]) {
    assert.deepEqual(getPendingApprovals(snapshot), []);
    assert.equal(hasPendingAction(snapshot), false);
    assert.notEqual(toThreadMessages(snapshot).at(-1).status.type, "requires-action");
  }
  assert.equal(getPendingApprovals({ ...before, messages: [] })[0].requestId, "ask-goal-0");
});

test("a terminal session error invalidates the last open goal even before a new writer attaches", async () => {
  const before = goalSnapshot(1);
  const ctx = context();
  ctx.store.snapshot = { ...before, error: new SessionNotActiveError() };
  ctx.recoverDeadSession = () => { ctx.calls.push("recover"); return true; };
  const pending = getPendingApprovals(before)[0];
  const result = await sendWithRetry(ctx, { answers: [{ interactionId: pending.requestId, optionId: "approve" }] },
    { eventBaseline: 0, answerSource: { sessionId: "session", pending } });
  assert.equal(result.outcome, "failed");
  assert.deepEqual(ctx.calls, ["recover"]);
});

test("a 409 on goal approval resets the real store, never forwarding the decision to the next session", async t => {
  const { events, session } = goalSnapshot(4, [submitted]);
  const ctx = context();
  const store = new SessionStore({ baseUrl: "https://example.test", initialEvents: events,
    initialSession: { ...session, inbox: "old-inbox" } });
  ctx.store = store;
  const posted = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (init?.method !== "POST") return new Response(null, { status: 404 });
    posted.push({ path: new URL(url).pathname, body: JSON.parse(init.body) });
    if (posted.length === 1) return Response.json({ code: "session_not_active" }, { status: 409 });
    return Response.json({ sessionId: "new", deliveryId: "next", inbox: "new-inbox" },
      { status: 202, headers: { "x-eve-session-id": "new" } });
  });
  store.setCallbacks({ prepareSend: async input => ({ ...input, clientContext: { eveChatId: "same-chat" } }) });
  const pending = getPendingApprovals(store.snapshot)[0];
  ctx.recoverDeadSession = () => {
    assert.deepEqual(getPendingApprovals(store.snapshot).map(p => p.requestId),
      ["ask-goal-1", "ask-goal-2", "ask-goal-3"]);
    store.newSession();
    return true;
  };
  const approval = { answers: [{ interactionId: pending.requestId, optionId: "approve" }] };
  const options = { eventBaseline: events.length, answerSource: { sessionId: "session", pending } };
  const result = await sendWithRetry(ctx, approval, options);
  assert.equal(result.outcome, "failed");
  assert.equal(store.snapshot.session, undefined);
  assert.equal(store.snapshot.error, undefined);
  assert.equal(store.snapshot.status, "idle");
  assert.deepEqual(getPendingApprovals(store.snapshot), []);
  await sendWithRetry(ctx, approval, options);
  assert.equal(posted.length, 1);
  assert.deepEqual(posted[0].body.answers, approval.answers);
  const delivery = await store.send({ message: "Review what is left" });
  assert.equal(delivery.sessionId, "new");
  assert.deepEqual(posted.map(p => p.path), ["/eve/v1/session/session", "/eve/v1/session"]);
  assert.deepEqual(posted[1].body.clientContext, { eveChatId: "same-chat" });
  assert.equal(posted[1].body.answers, undefined);
  assert.equal(posted[1].body.inbox, undefined);
  store.newSession();
});

test("a local answer blocks a second tap before the stream catches up and retracts on failure", async () => {
  const { session, events } = goalSnapshot(1);
  const store = new SessionStore({ baseUrl: "https://example.test", initialSession: session, initialEvents: events });
  const prepare = Promise.withResolvers();
  store.setCallbacks({ prepareSend: () => prepare.promise });
  const pending = getPendingApprovals(store.snapshot)[0];
  const payload = { answers: [{ interactionId: pending.requestId, optionId: "approve" }] };
  const submission = store.send(payload);
  try {
    assert.deepEqual(getPendingApprovals(store.snapshot), []);
    const ctx = context();
    ctx.store.snapshot = store.snapshot;
    const second = await sendWithRetry(ctx, payload, {
      eventBaseline: events.length, answerSource: { sessionId: "session", pending },
    });
    assert.equal(second.outcome, "failed");
    assert.deepEqual(ctx.calls, []);
  } finally {
    prepare.reject(new Error("not prepared"));
    await assert.rejects(submission, /not prepared/);
  }
  assert.deepEqual(getPendingApprovals(store.snapshot), [pending]);
});

test("two child requests on one call use distinct live parent ids, never the child's id", async () => {
  const relay = i => ({
    ...minimalByType["interaction.opened"],
    data: {
      interactionId: `parent-${i}`, subject: { callId: "delegate" },
      origin: { sessionId: "child", interactionId: `child-${i}`,
        call: { callId: `create-${i}`, name: "create_goal", input: { title: `Goal ${i}` } } },
      request: { kind: "approval", prompt: `Save this goal?\nGoal ${i}`, options: [{ id: "approve", label: "Approve" }] },
    },
  });
  const snapshot = goalSnapshot(0, [
    { ...minimalByType["call.requested"], data: { ...minimalByType["call.requested"].data,
      callId: "delegate", capability: { kind: "agent", name: "helper" } } },
    relay(1), relay(2),
  ]);
  const child = pendingForChild(snapshot, "delegate");
  assert.deepEqual(child.map(p => p.requestId), ["parent-1", "parent-2"]);
  assert.deepEqual(child, getPendingApprovals(snapshot));
  assert.deepEqual(pendingForChild(snapshot, "other"), []);
  assert.equal(child[0].toolName, "create_goal");
  assert.equal(child[0].detail, "Goal 1");
  const ctx = context();
  ctx.store.snapshot = snapshot;
  for (const interactionId of ["child-1", "parent-1"]) {
    const result = await sendWithRetry(ctx, { answers: [{ interactionId, optionId: "approve" }] },
      { eventBaseline: 0, answerSource: { sessionId: "session", pending: child[0] } });
    assert.equal(result.outcome, interactionId === "parent-1" ? "accepted" : "failed");
  }
  assert.equal(ctx.calls.filter(c => c === "send").length, 1);
});

test("the oldest unanswered free-text question owns the composer", () => {
  const asks = ["first", "second"].map(interactionId => ({
    ...minimalByType["interaction.opened"],
    data: { interactionId, subject: { turnId: "turn_fix" },
      request: { kind: "question", prompt: interactionId, allowFreeform: true } },
  }));
  const first = goalSnapshot(0, asks);
  const next = goalSnapshot(0, [...asks, {
    ...submitted, data: { ...submitted.data, interactionId: "first", value: { text: "yes" } },
  }]);
  assert.equal(oldestTextOnlyQuestion(getPendingApprovals(first)).requestId, "first");
  assert.equal(oldestTextOnlyQuestion(getPendingApprovals(next)).requestId, "second");
  assert.equal(getPendingApprovals({ messages: next.messages }).length, 1);
});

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

test("inactive decisions retire the writer without replaying the option or explanatory text", async () => {
  for (const kind of ["question", "approval"]) {
    const ctx = context();
    const pending = { ...question, kind, options: [{ id: "cancel" }] };
    ctx.store.snapshot.view = withRequest(pending);
    ctx.recoverDeadSession = () => {
      ctx.calls.push("recover");
      ctx.store.snapshot.session = undefined;
      return true;
    };
    ctx.store.send = async () => {
      ctx.calls.push("send");
      throw new SessionNotActiveError();
    };
    const result = await sendWithRetry(ctx, {
      answers: [{ interactionId: "q", optionId: "cancel", text: "later" }],
    }, { eventBaseline: 0, answerSource: { sessionId: "session", pending } });
    assert.equal(result.outcome, "failed");
    assert.equal(result.uncertain, false);
    assert.deepEqual(ctx.calls, ["send", "recover"]);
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

test("known inactivity is handled before dispatch; a concurrent stream failure never permits replay", async () => {
  for (const throws of [true, false]) {
    const ctx = context();
    ctx.store.snapshot.error = new SessionNotActiveError();
    ctx.recoverDeadSession = () => {
      ctx.calls.push("recover");
      ctx.store.snapshot = { ...ctx.store.snapshot, session: undefined, error: undefined };
      return true;
    };
    ctx.store.send = async () => {
      ctx.calls.push("send");
      if (throws) {
        ctx.store.snapshot.error = new SessionNotActiveError();
        throw new Error("lost receipt");
      }
    };
    const result = await sendWithRetry(ctx, { message: "hello" });
    assert.equal(result.uncertain, true);
    assert.deepEqual(ctx.calls, ["recover", "send"]);
    assert.ok(!ctx.calls.includes("clearPending"));
  }
});

test("expiry on a concurrent read cannot authorize a second POST after a missing receipt", async () => {
  const ctx = context();
  ctx.recoverDeadSession = () => assert.fail("a read is not a POST rejection");
  ctx.store.send = async () => {
    ctx.calls.push("send");
    ctx.store.snapshot.error = new SessionNotActiveError();
  };
  const result = await sendWithRetry(ctx, { message: "hello" });
  assert.equal(result.uncertain, true);
  assert.deepEqual(ctx.calls, ["send", "resume"]);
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

test("a live answer is accepted without reconnecting when eve consumes answers_<id>", async () => {
  const pending = {
    kind: "approval",
    requestId: "q",
    options: [{ id: "yes", label: "Yes" }],
  };
  const ctx = context([
    { type: "delivery.consumed", data: { deliveryId: "answers_expected" } },
  ]);
  ctx.store.snapshot.view = withRequest(pending);
  const result = await sendWithRetry(
    ctx,
    { answers: [{ interactionId: "q", optionId: "yes" }] },
    { eventBaseline: 0, answerSource: { sessionId: "session", pending } },
  );
  assert.deepEqual(result, { outcome: "accepted", deliveryId: "expected" });
  assert.equal(ctx.calls.includes("resume"), false);
});
