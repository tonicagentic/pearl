import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { SessionStore } from "eve/client";
import { canWarmWriter, createChatWriter, followWebTurn, recoverFirstDraft } from "../app/_components/chat-writer.ts";
import {
  DEFAULT_MODEL_KEY, getExplicitModelSelection, getModelSelection, setModelSelection,
} from "../app/_components/model-selection.ts";
import { historyIndexes, remainingLegacyTurns } from "../components/assistant-ui/elements/legacy-history.ts";
import { displayTurns, historyEventTurns } from "../lib/chat/offline-history.ts";
import type { ActiveChat } from "../lib/chat/types.ts";

const cursor = { sessionId: "warm", streamIndex: 0, inbox: "opaque" };
const user = { id: "quick:c:1", role: "user", text: "yes" } as const;

test("only an empty active online writer can warm; pending is a draft, not a send", () => {
  const ready = { active: true, authenticated: true, eligible: true, online: true, chat: null };
  assert.ok(canWarmWriter(ready));
  for (const flag of ["active", "authenticated", "eligible", "online"]) {
    assert.equal(canWarmWriter({ ...ready, [flag]: false }), false);
  }
  const empty: ActiveChat = {
    id: "chat", title: "", events: [], nextEventIndex: 0, hydratedFromIndex: 0,
    spokenTurns: [], quickTurns: [], pendingUserMessage: null, session: undefined,
    projectId: null, remoteAgentId: null, customAgent: null, builtinSpecialistKey: null,
  };
  const draft = { ...empty, pendingUserMessage: "yes" };
  assert.equal(recoverFirstDraft(draft), "yes");
  assert.equal(recoverFirstDraft({ ...draft, session: cursor }), null);
  assert.equal(recoverFirstDraft({ ...draft, nextEventIndex: 1 }), null);
  for (const chat of [draft, { ...empty, session: cursor }, { ...empty, quickTurns: [user] }]) {
    assert.equal(canWarmWriter({ ...ready, chat }), false);
  }
});

test("native concurrent prewarms create one idle writer, without a stream or turn", async (t) => {
  const posts: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(options.method, "POST");
    assert.equal(options.body, undefined);
    posts.push(String(url));
    return Response.json({ sessionId: cursor.sessionId });
  });
  const store = new SessionStore({ baseUrl: "https://example.test", followWhile: followWebTurn });
  const retired: unknown[] = [];
  const writer = createChatWriter(undefined, (session) => retired.push(session));
  store.setCallbacks({ onSessionChange: writer.observe });
  writer.warm();
  await Promise.all([store.prewarm(), store.prewarm()]);
  assert.deepEqual(posts, ["https://example.test/eve/v1/session"]);
  assert.equal(store.snapshot.status, "idle");
  assert.equal(writer.prepare()?.sessionId, cursor.sessionId);
  writer.denied();
  writer.abandon();
  assert.deepEqual(retired, [store.snapshot.session]);
});

test("a late unused prewarm retires once; a pending bind is protected even on navigation", () => {
  const retired: unknown[] = [];
  const writer = createChatWriter(undefined, (session) => retired.push(session));
  assert.ok(writer.warm());
  assert.equal(writer.warm(), false);
  writer.abandon();
  writer.observe(cursor);
  writer.abandon();
  assert.deepEqual(retired, [cursor]);

  const sending = createChatWriter(undefined, () => assert.fail("retired a binding session"));
  sending.warm();
  sending.observe(cursor);
  assert.equal(sending.prepare(), cursor);
  assert.equal(sending.bound, false);
  sending.abandon();
  const restored = createChatWriter(cursor, () => assert.fail("retired a saved session"));
  assert.equal(restored.warm(), false);
  assert.equal(restored.prepare(), cursor);
  restored.abandon();

  const late = createChatWriter(undefined, () => assert.fail("retired an active session"));
  late.warm();
  assert.equal(late.prepare(), undefined);
  late.observe(cursor);
  late.bind();
  assert.equal(late.session, cursor);
  late.abandon();
});

test("legacy display strips actions and deduplicates stable IDs, not identical text", () => {
  const turns = displayTurns([{ ...user, jobHandoff: { prompt: "never" } }, user]);
  assert.deepEqual(remainingLegacyTurns(turns, []), [user]);
  const voice = { ...user, id: "live:c:1" };
  const imported = { metadata: { custom: { historyId: user.id } } };
  const messages = [imported, imported, { metadata: { custom: { historyId: "event:42" } } }];
  const archive = historyEventTurns({ type: "delivery.consumed", data: { parts: [{ type: "text", text: "yes" }] } }, 42);
  assert.equal(historyIndexes(messages).get(user.id), 0);
  assert.deepEqual(remainingLegacyTurns([...turns, voice, ...archive], messages), [voice]);
});

test("picking the displayed default explicitly pins Sol; invalid keys do not pin", () => {
  assert.equal(getModelSelection(), DEFAULT_MODEL_KEY);
  setModelSelection("invalid");
  assert.equal(getExplicitModelSelection(), undefined);
  setModelSelection(DEFAULT_MODEL_KEY);
  assert.equal(getExplicitModelSelection(), DEFAULT_MODEL_KEY);
  setModelSelection("auto");
  assert.equal(getExplicitModelSelection(), "auto");
});

test("database preparation retries only the same request and preserves rate denials", async (t) => {
  // Isolate this client test from Next server actions.
  const actions = `export const appendChatEventAction=0, appendChatEventsAction=0,
    checkSendLimitAction=0, clearChatPendingMessageAction=0, createChatAction=0,
    deleteChatAction=0, markChatPendingMessageAction=0, markChatReadAction=0,
    saveChatSessionStateAction=0, saveChatSnapshotAction=0, skipChatAuthorizationAction=0,
    upgradeChatTitleAction=0;`;
  const hooks = registerHooks({
    resolve: (id, ctx, next) => id === "@/app/actions/chat"
      ? { url: `data:text/javascript,${encodeURIComponent(actions)}`, shortCircuit: true }
      : next(id, ctx),
  });
  t.after(() => hooks.deregister());
  const { prepareClientChat } = await import("../lib/chat/persistence-client.ts");
  const input = { requestId: "one", message: "yes", session: cursor };
  const denial = { allowed: false, retryAfter: 5, message: "wait" };
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "/api/chats/prepare");
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(String(options.body)), input);
    if (++calls === 1) throw new TypeError("Network request failed");
    return Response.json(denial, { status: 429 });
  });
  assert.deepEqual(await prepareClientChat(input), denial);
  assert.equal(calls, 2);
});
