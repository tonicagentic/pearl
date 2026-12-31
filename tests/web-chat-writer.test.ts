import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { SessionStore } from "eve/client";
import { canWarmWriter, createChatWriter, followWebTurn, recoverFirstDraft } from "../app/_components/chat-writer.ts";
import {
  createWebWorkMode, initialWorkMode, workModeContext,
} from "../app/_components/web-work-mode.ts";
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
    workMode: "auto",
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

test("picking the displayed default explicitly selects Auto; invalid keys do not pin", () => {
  assert.equal(getModelSelection(), DEFAULT_MODEL_KEY);
  setModelSelection("invalid");
  assert.equal(getExplicitModelSelection(), undefined);
  setModelSelection(DEFAULT_MODEL_KEY);
  assert.equal(getExplicitModelSelection(), DEFAULT_MODEL_KEY);
  setModelSelection("auto");
  assert.equal(getExplicitModelSelection(), "auto");
});

async function loadPersistenceClient() {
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
  try {
    return await import("../lib/chat/persistence-client.ts");
  } finally {
    hooks.deregister();
  }
}

test("database preparation retries only the same request and preserves rate denials", async (t) => {
  const { prepareClientChat } = await loadPersistenceClient();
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

test("work mode uses the specialist only as a default, scoped to one chat", async () => {
  const specialist = { builtinSpecialistKey: "coder" };
  assert.equal(initialWorkMode(specialist), "coder");
  assert.equal(initialWorkMode({ ...specialist, workMode: "auto" }), "auto");
  assert.equal(initialWorkMode({ ...specialist, workMode: "mail" }), "mail");
  assert.equal(initialWorkMode({ builtinSpecialistKey: "unknown" }), "auto");
  const temporary = createWebWorkMode(initialWorkMode(null), () => {});
  await temporary.select("researcher");
  assert.deepEqual(workModeContext(temporary.mode, null, null), { eveWorkMode: "researcher" });
  assert.deepEqual(workModeContext(temporary.mode, "custom", null), {});
  assert.deepEqual(workModeContext(temporary.mode, null, "remote"), {});
  assert.equal(createWebWorkMode(initialWorkMode(null), () => {}).mode, "auto");
});

test("only creation sends work mode; explicit PATCH and prepare return authoritative values", async (t) => {
  const { prepareClientChat, setClientChatWorkMode } = await loadPersistenceClient();
  const requests: unknown[] = [];
  const chat = { id: "a/b", title: "", projectId: "project" };
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    requests.push([url, options.method, JSON.parse(String(options.body))]);
    return options.method === "PATCH"
      ? Response.json({ ok: true, workMode: "auto" })
      : Response.json({ allowed: true, chat: {
          ...chat, workMode: requests.length === 1 ? "coder" : "researcher",
        } });
  });
  const work = createWebWorkMode("coder", () => {});
  const first = { requestId: "one", workMode: work.mode, projectId: chat.projectId };
  await work.prepare(() => prepareClientChat(first));
  await work.select("auto", (mode) => setClientChatWorkMode("database", chat.id, mode));
  assert.deepEqual(workModeContext(work.mode, null, null), { eveWorkMode: "auto" });
  const next = { chatId: chat.id, requestId: "two", projectId: chat.projectId };
  await work.prepare(() => prepareClientChat({ ...next, workMode: work.mode }));
  assert.deepEqual(workModeContext(work.mode, null, null), { eveWorkMode: "researcher" });
  assert.deepEqual(requests, [
    ["/api/chats/prepare", "POST", first],
    ["/api/chats/a%2Fb", "PATCH", { workMode: "auto" }],
    ["/api/chats/prepare", "POST", next],
  ]);
});

test("immediate send waits for work mode save, and a failed save never silently sends", async () => {
  const work = createWebWorkMode("coder", () => {});
  const patch = Promise.withResolvers<"auto">();
  const saving = work.select("auto", () => patch.promise);
  let sends = 0;
  const send = async () => {
    sends++;
    return { allowed: true, chat: { id: "a", title: "", projectId: null, workMode: work.mode } } as const;
  };
  const preparing = work.prepare(send);
  assert.equal(sends, 0);
  patch.resolve("auto");
  await Promise.all([saving, preparing]);
  assert.equal(work.mode, "auto");
  assert.equal(sends, 1);

  const failed = work.select("mail", async () => { throw new Error("not saved"); });
  await Promise.all([assert.rejects(failed, /not saved/), assert.rejects(work.prepare(send), /not saved/)]);
  assert.equal(sends, 1);
  assert.equal(work.mode, "auto");
});

test("a late prepare cannot overwrite a newer canonical work mode", async () => {
  const work = createWebWorkMode("coder", () => {});
  const older = Promise.withResolvers<void>();
  const chat = { id: "chat", projectId: null, title: "test" };
  const slow = work.prepare(async () => {
    await older.promise;
    return { allowed: true, chat: { ...chat, workMode: "coder" } };
  });
  await work.prepare(async () => ({ allowed: true, chat: { ...chat, workMode: "auto" } }));
  older.resolve();
  await slow;
  assert.equal(work.mode, "auto");
});

test("browser-only work mode survives reopening without network requests", async (t) => {
  const { createClientChat, getClientChat, setClientChatWorkMode } = await loadPersistenceClient();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  t.mock.method(globalThis, "fetch", () => assert.fail("unexpected network request"));
  const chat = await createClientChat("browser", { workMode: "designer" });
  assert.equal((await getClientChat("browser", chat.id))?.workMode, "designer");
  await setClientChatWorkMode("browser", chat.id, "auto");
  assert.equal((await getClientChat("browser", chat.id))?.workMode, "auto");
});
