import type {
  ClientSessionState,
  SessionStore,
  SessionStoreSnapshot,
  SessionStreamEvent,
} from "eve/client";
import { createChatBinding } from "../src/chat/binding";
import { runActiveStoreEffect } from "../src/chat/store-callbacks";
import { sendRequest } from "../src/chat/send-request";
import { chatWorkMode } from "../src/chat/work-mode";
import { setAgentMode } from "../src/agent-mode";
import { getRemoteAgentSelection } from "../src/remote-agent-selection";
import { getEphemeralMode } from "../src/ephemeral-mode";
import { traceLiveSync } from "../src/stream-trace";
import {
  appendChatEvents,
  prepareChatSend,
  checkSendLimit,
  saveChatSession,
  saveChatSnapshot,
} from "../src/chats-client";

// The shared recovery module resolves its own ESM copy of eve outside mobile.
jest.mock(require.resolve("eve/client", { paths: [__dirname + "/../../lib"] }), () => ({
  SessionNotActiveError: { is: () => false },
  ClientError: { is: () => false },
}));
jest.mock("../src/chats-client", () => ({
  appendChatEvents: jest.fn(),
  prepareChatSend: jest.fn(),
  checkSendLimit: jest.fn(),
  saveChatSession: jest.fn(),
  saveChatSnapshot: jest.fn(),
}));
jest.mock("../src/stream-trace", () => ({
  beginLiveTrace: jest.fn(),
  traceLiveTick: jest.fn(),
  traceLiveStage: jest.fn(),
  finishLiveTrace: jest.fn(),
  traceLiveSync: jest.fn(),
}));
jest.mock("../src/live-reply-text", () => ({
  absorbContentDelta: jest.fn(),
  getLiveReplyVersion: () => 0,
  flushLiveReplyPublish: jest.fn(),
  clearLiveReplyText: jest.fn(),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("node:crypto").randomUUID() }));
jest.mock("../src/remote-agent-selection", () => ({ getRemoteAgentSelection: jest.fn(() => null) }));
jest.mock("../src/ephemeral-mode", () => ({ getEphemeralMode: jest.fn(() => false) }));
jest.mock("../src/connected-agents-client", () => ({}));

const append = jest.mocked(appendChatEvents);
const saveSession = jest.mocked(saveChatSession);
const snapshot = jest.mocked(saveChatSnapshot);

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  append.mockResolvedValue({ ok: true });
  saveSession.mockResolvedValue({ ok: true });
  snapshot.mockResolvedValue({ ok: true });
});

afterEach(() => {
  jest.useRealTimers();
});

function harness(nextEventIndex = 0, hydratedFromIndex = 0) {
  const binding = createChatBinding({
    id: "chat",
    title: "New chat",
    projectId: null,
    remoteAgentId: null,
    customAgent: null,
    builtinSpecialistKey: null,
    pendingMessage: null,
    nextEventIndex,
    hydratedFromIndex,
    savedEventCount: 0,
    archivedEvents: [],
  });
  const events: SessionStreamEvent[] = [];
  let callbacks!: Parameters<SessionStore["setCallbacks"]>[0];
  const state = {
    status: "busy",
    view: {},
    events,
    messages: [],
    session: undefined as ClientSessionState | undefined,
  };
  let subscriber!: () => void;
  const store = {
    observe: () => jest.fn(),
    subscribe: (notify: () => void) => {
      subscriber = notify;
      return jest.fn();
    },
    resume: jest.fn().mockResolvedValue(undefined),
    setCallbacks: (value: typeof callbacks) => {
      callbacks = value;
    },
    snapshot: state,
  } as unknown as SessionStore;
  const activeStoreRef = { current: store as SessionStore | null };
  const setChats = jest.fn();
  const cleanup = runActiveStoreEffect({
    store,
    bindings: new WeakMap([[store, binding]]),
    activeStoreRef,
    activeChatIdRef: { current: binding.id },
    activeProjectIdRef: { current: null },
    activeCustomAgentRef: { current: null },
    backgroundPresenceUnsubs: { current: new Map() },
    setPersistenceError: jest.fn(),
    setPendingMessage: jest.fn(),
    setActiveTitle: jest.fn(),
    setChats,
    setActiveChatId: jest.fn(),
    setActiveProjectIdState: jest.fn(),
    setConnectionError: jest.fn(),
    reloadChats: jest.fn(),
    touchRetained: jest.fn(),
    evictRetainedOverflow: jest.fn(),
    patchChatPresence: jest.fn(),
    markActiveChatRead: jest.fn(),
  });
  function cursor(streamIndex: number, sessionId = "session", inbox = "opaque") {
    state.session = { sessionId, streamIndex, inbox };
    callbacks.onSessionChange!(state.session);
  }
  function emit(type = "content.delta", endOfLine = true) {
    const event = {
      type,
      data: type === "delivery.consumed"
        ? { parts: [{ text: "Hello" }] }
        : { delta: "x", partId: "part" },
      meta: { position: { line: events.length, index: 0 }, endOfLine },
    } as SessionStreamEvent;
    events.push(event);
    callbacks.onEvent!(event);
  }
  function line(type = "content.delta") {
    emit(type);
    cursor(events.length);
  }
  const finish = () => callbacks.onFinish!({
    ...state,
    events: [...events],
  } as unknown as SessionStoreSnapshot);
  const backgroundIdle = () => {
    activeStoreRef.current = null;
    state.status = "idle";
    subscriber();
  };
  return { store, binding, state, callbacks, line, emit, cursor, finish, cleanup, backgroundIdle, setChats };
}

it.each(["chat", "job"] as const)("prepares a new %s once per attempt with a stable id and full cursor", async (kind) => {
  const { binding, callbacks, state, setChats } = harness();
  binding.id = null;
  binding.projectId = "project";
  await binding.workMode.select("coder");
  state.session = { sessionId: "warm", streamIndex: 0, inbox: "opaque" };
  const input = { message: "hello" };
  const preview = {};
  const { requestId } = sendRequest(input, preview, kind);
  jest.mocked(prepareChatSend)
    .mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValue({ allowed: true, chat: { id: "saved", title: "Hello", projectId: "project", workMode: "coder" } });
  await expect(callbacks.prepareSend!(input)).rejects.toThrow("timeout");
  expect(binding.sendPrepared).toBe(false);
  expect(setChats).not.toHaveBeenCalled();
  const sent = await callbacks.prepareSend!(input);
  expect(sent.clientContext).toMatchObject({ eveChatId: "saved", eveWorkMode: "coder" });
  expect(binding.pendingMessage).toBe("hello");
  expect(binding.sendPrepared).toBe(true);
  expect(setChats.mock.calls[0]![0]([])[0]).toMatchObject({
    id: "saved", mode: kind === "job" ? "durable" : "quick",
  });
  expect(prepareChatSend).toHaveBeenCalledTimes(2);
  for (const [body] of jest.mocked(prepareChatSend).mock.calls) {
    expect(body).toMatchObject({
      chatId: null, requestId, kind, message: "hello", projectId: "project", session: state.session, workMode: "coder",
    });
  }
  const resend = { ...input };
  expect(sendRequest(resend, preview).requestId).toBe(requestId);
  await callbacks.prepareSend!(resend);
  expect(prepareChatSend).toHaveBeenLastCalledWith(expect.objectContaining({
    chatId: null, kind, requestId, projectId: "project", workMode: "coder",
  }));
  expect(setChats).toHaveBeenCalledTimes(1);
  const followUp = { message: "again" };
  await callbacks.prepareSend!(followUp);
  expect(prepareChatSend).toHaveBeenLastCalledWith(expect.objectContaining({
    chatId: "saved", message: "again", requestId: expect.not.stringMatching(requestId),
  }));
  expect(checkSendLimit).not.toHaveBeenCalled();
  expect(jest.mocked(prepareChatSend).mock.calls.at(-1)![0]).not.toHaveProperty("workMode");
});

it("waits for the PATCH and lets canonical Auto override the origin, old GET and stale resend", async () => {
  const { binding, callbacks } = harness();
  binding.builtinSpecialistKey = "researcher";
  binding.projectId = "project";
  expect(chatWorkMode({ builtinSpecialistKey: "researcher" })).toBe("researcher");
  expect(chatWorkMode({ builtinSpecialistKey: "researcher", workMode: "auto" })).toBe("auto");
  const refresh = binding.workMode.captureRefresh();
  let done!: () => void;
  const save = binding.workMode.select("mail", () => new Promise<void>((resolve) => { done = resolve; }));
  jest.mocked(prepareChatSend).mockResolvedValueOnce({
    allowed: true, chat: { id: "chat", title: "Research", projectId: "project", workMode: "auto" },
  });
  setAgentMode("plan");
  try {
    const sending = callbacks.prepareSend!({
      message: "follow-up", clientContext: { eveWorkMode: "coder", eveBuiltinSpecialist: "researcher" },
    });
    expect(prepareChatSend).not.toHaveBeenCalled();
    done();
    await save;
    const sent = await sending;
    refresh("researcher");
    expect(prepareChatSend).toHaveBeenCalledTimes(1);
    expect(jest.mocked(prepareChatSend).mock.calls[0]![0]).not.toHaveProperty("workMode");
    expect(sent.clientContext).toMatchObject({ eveWorkMode: "auto", eveAgentMode: "plan", eveProjectId: "project" });
    expect(sent.clientContext).not.toHaveProperty("eveBuiltinSpecialist");
    expect(binding.workMode.getSnapshot()).toEqual({ mode: "auto", locked: false });
  } finally {
    setAgentMode("agent");
  }
});

it.each(["remote", "custom"])("omits mode for a %s agent even on retry", async (kind) => {
  const { binding, callbacks } = harness();
  if (kind === "remote") jest.mocked(getRemoteAgentSelection).mockReturnValueOnce("remote");
  else binding.customAgent = { id: "custom" } as NonNullable<typeof binding.customAgent>;
  jest.mocked(prepareChatSend).mockResolvedValueOnce({
    allowed: true, chat: { id: "chat", title: "Chat", projectId: null, workMode: "mail" },
  });
  const sent = await callbacks.prepareSend!({ message: "hello", clientContext: { eveWorkMode: "mail" } });
  expect(sent.clientContext).not.toHaveProperty("eveWorkMode");
});

it("limits a temporary send without preparing a saved chat", async () => {
  const { binding, callbacks, setChats } = harness();
  binding.id = null;
  await binding.workMode.select("designer");
  jest.mocked(getEphemeralMode).mockReturnValue(true);
  jest.mocked(checkSendLimit).mockResolvedValueOnce({ allowed: true });
  try {
    const sent = await callbacks.prepareSend!({ message: "temporary" });
    expect(sent.clientContext).toMatchObject({ eveEphemeral: "true", eveWorkMode: "designer" });
    expect(checkSendLimit).toHaveBeenCalledTimes(1);
    expect(prepareChatSend).not.toHaveBeenCalled();
    expect(setChats).not.toHaveBeenCalled();
  } finally {
    jest.mocked(getEphemeralMode).mockReturnValue(false);
  }
});

it.each([
  [-32, -32, 0],
  [2035, 35, 2035],
])("syncs from the transcript offset for server cursor %i", async (next, from, expected) => {
  const { binding, line } = harness(next, from);
  expect(binding.hydratedFromIndex).toBe(Math.max(0, from));
  line("delivery.consumed");
  line("turn.settled");
  await jest.runAllTimersAsync();
  await binding.queue;
  expect(append.mock.calls.flatMap(([, rows]) => rows.map(row => row.eventIndex)))
    .toEqual([expected, expected + 1]);
  expect(binding.confirmedNextIndex).toBe(expected + 2);
  expect(binding.syncFailed).toBe(false);
});

it("counts sync requests for 101 lines arriving 10 ms apart through turn finish", async () => {
  const { store, binding, line, finish } = harness();
  line("delivery.consumed");
  for (let i = 0; i < 99; i++) {
    await jest.advanceTimersByTimeAsync(10);
    line();
  }
  await jest.advanceTimersByTimeAsync(10);
  line("turn.settled");
  finish();
  await jest.runAllTimersAsync();
  await binding.queue;
  // Before batching: 102 appends (last row twice) + 101 standalone cursor writes.
  expect(append).toHaveBeenCalledTimes(6);
  expect(saveSession).not.toHaveBeenCalled();
  expect(snapshot).not.toHaveBeenCalled();
  expect(append.mock.calls.map(([, , options]) => options?.session?.streamIndex))
    .toEqual([20, 40, 60, 80, 100, 101]);
  expect(append.mock.calls.flatMap(([, rows]) => rows.map(row => row.eventIndex)))
    .toEqual(Array.from({ length: 101 }, (_, i) => i));
  expect(append.mock.calls.at(-1)?.[2]?.upgradeTitleFrom).toBe("Hello");
  expect(traceLiveSync).toHaveBeenCalledTimes(6);
  expect(traceLiveSync).toHaveBeenLastCalledWith(store, 1, true);
});

it("uses the first event's deadline and does not publish an interrupted line", async () => {
  const { binding, line, emit, callbacks, store, state } = harness();
  line();
  await jest.advanceTimersByTimeAsync(220);
  line();
  emit("content.delta", false);
  expect(append).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(30);
  expect(append.mock.calls[0]?.[1]).toHaveLength(2);
  expect(append.mock.calls[0]?.[2]?.session?.streamIndex).toBe(2);
  state.events.pop(); // eve abandons this partial line before onError.
  callbacks.onError!(new Error("interrupted"));
  expect(store.resume).toHaveBeenCalledTimes(1);
  line();
  await jest.advanceTimersByTimeAsync(250);
  expect(append).toHaveBeenCalledTimes(2);
  expect(append.mock.calls[1]?.[1]).toEqual([{ eventIndex: 2, event: state.events[2] }]);
  expect(binding.confirmedNextIndex).toBe(3);
});

it("never splits one large line or assumes a cursor equals an event count", async () => {
  const { emit, cursor, binding } = harness();
  for (let i = 0; i < 20; i++) emit("content.delta", false);
  await jest.advanceTimersByTimeAsync(500);
  expect(append).not.toHaveBeenCalled();
  emit();
  cursor(5);
  await binding.queue;
  expect(append.mock.calls[0]?.[1]).toHaveLength(21);
  expect(append.mock.calls[0]?.[2]?.session?.streamIndex).toBe(5);
});

it("counts a replayed line only on commit and never appends its archived text", async () => {
  const { binding, callbacks, emit, state, cursor, line, finish } = harness(140, 100);
  binding.replayThrough = 2;
  emit("delivery.consumed", false);
  state.events.pop();
  callbacks.onError!(new Error("interrupted"));
  expect(binding.acknowledgedLiveCount).toBe(0);
  emit("delivery.consumed", false);
  emit();
  cursor(2);
  line("turn.settled");
  finish();
  await binding.queue;
  expect(append.mock.calls.flatMap(([, rows]) => rows)).toEqual([
    { eventIndex: 140, event: state.events[2] },
  ]);
  expect(binding.acknowledgedLiveCount).toBe(3);
  expect(binding.confirmedNextIndex).toBe(141);
  expect(binding.transcript).toEqual([]);
});

it("persists cursor-only updates, including inbox changes, without duplicates or rewinds", async () => {
  const { cursor, finish, binding, store } = harness();
  cursor(9);
  cursor(7);
  await jest.advanceTimersByTimeAsync(250);
  cursor(9);
  finish();
  await binding.queue;
  expect(append).toHaveBeenCalledTimes(1);
  expect(append).toHaveBeenCalledWith("chat", [], {
    expectedNextIndex: 0, expectedSessionId: null,
    session: { sessionId: "session", streamIndex: 9, inbox: "opaque" },
  });
  cursor(9, "session", "updated");
  finish();
  cursor(0, "replacement");
  finish();
  await binding.queue;
  expect(append.mock.calls[1]?.[2]?.session?.inbox).toBe("updated");
  expect(append.mock.calls[2]?.[2]?.session?.sessionId).toBe("replacement");
  expect(traceLiveSync).toHaveBeenLastCalledWith(store, 0, true);
});

it("serializes retries and finish, tracing each real attempt once", async () => {
  const { binding, line, finish } = harness();
  append.mockRejectedValueOnce(new TypeError("network unavailable"));
  for (let i = 0; i < 20; i++) line();
  line("turn.settled");
  finish();
  finish();
  await jest.advanceTimersByTimeAsync(299);
  expect(append).toHaveBeenCalledTimes(1);
  expect(binding.confirmedNextIndex).toBe(0);
  await jest.advanceTimersByTimeAsync(1);
  await binding.queue;
  expect(append).toHaveBeenCalledTimes(3);
  expect(append.mock.calls[0]).toEqual(append.mock.calls[1]);
  expect(append.mock.calls[2]?.[1]).toHaveLength(1);
  expect(append.mock.calls[2]?.[2]?.session?.streamIndex).toBe(21);
  expect(traceLiveSync).toHaveBeenCalledTimes(3);
  expect(binding.confirmedNextIndex).toBe(21);
  expect(binding.batch).toEqual([]);
});

it("combines title, cursor and rows when the size threshold lands on finish", async () => {
  const { line, finish, binding } = harness();
  line("delivery.consumed");
  for (let i = 0; i < 18; i++) line();
  line("turn.settled");
  finish();
  await binding.queue;
  expect(append).toHaveBeenCalledTimes(1);
  expect(append.mock.calls[0]?.[1]).toHaveLength(20);
  expect(append.mock.calls[0]?.[2]).toEqual({
    expectedNextIndex: 0, expectedSessionId: null,
    session: { sessionId: "session", streamIndex: 20, inbox: "opaque" },
    upgradeTitleFrom: "Hello",
  });
});

it("surfaces cursor-only failure and retries it without requiring another event", async () => {
  const { cursor, binding } = harness();
  append.mockRejectedValueOnce(new Error("rejected"));
  cursor(4);
  await jest.advanceTimersByTimeAsync(250);
  expect(binding.syncFailed).toBe(true);
  expect(binding.confirmedSession).toBeUndefined();
  await binding.retrySync!();
  expect(append.mock.calls[1]).toEqual(append.mock.calls[0]);
  expect(binding.confirmedSession?.streamIndex).toBe(4);
  expect(binding.syncFailed).toBe(false);
});

it("keeps failed manual retries and excludes unfinished lines while streaming", async () => {
  const { binding, line, emit } = harness();
  line();
  emit("content.delta", false);
  append.mockRejectedValueOnce(new Error("rejected"));
  await binding.retrySync!();
  expect(binding.batch).toHaveLength(1);
  expect(binding.confirmedNextIndex).toBe(0);
  await binding.retrySync!();
  expect(append.mock.calls[1]).toEqual(append.mock.calls[0]);
  expect(binding.confirmedNextIndex).toBe(1);
  expect(binding.openLine).toHaveLength(1);
  expect(binding.batch).toEqual([]);
});

it("replays failed rows ahead of a later already-queued cursor", async () => {
  const { binding, line, finish } = harness();
  append.mockRejectedValueOnce(new Error("rejected"));
  for (let i = 0; i < 20; i++) line();
  line("turn.settled");
  finish();
  await binding.queue;
  expect(append).toHaveBeenCalledTimes(2);
  expect(append.mock.calls[1]?.[1].map(row => row.eventIndex))
    .toEqual(Array.from({ length: 21 }, (_, i) => i));
  expect(append.mock.calls[1]?.[2]?.session?.streamIndex).toBe(21);
  expect(binding.syncFailed).toBe(false);
  expect(binding.batch).toEqual([]);
});

it("does not advance over a missing retry prefix until finish can rebuild it", async () => {
  const { binding, line, finish } = harness();
  line();
  binding.batch.splice(0); // Simulate a missing prefix.
  line();
  await jest.advanceTimersByTimeAsync(250);
  expect(append).not.toHaveBeenCalled();
  expect(binding.syncFailed).toBe(true);
  expect(binding.confirmedNextIndex).toBe(0);
  finish();
  await binding.queue;
  expect(append.mock.calls[0]?.[1].map(row => row.eventIndex)).toEqual([0, 1]);
  expect(binding.confirmedSession?.streamIndex).toBe(2);
});

it("persists session end without waiting for a live turn finish during resume", async () => {
  const { binding, state, line } = harness();
  state.status = "resuming";
  line("turn.settled");
  line("session.ended");
  await binding.queue;
  expect(append).toHaveBeenCalledTimes(1);
  expect(append.mock.calls[0]?.[1]).toHaveLength(2);
  expect(binding.confirmedSession?.streamIndex).toBe(2);
});

it("retains the failed finish until retry and applies the upgraded title", async () => {
  const { binding, state, line, finish } = harness();
  append.mockRejectedValueOnce(new Error("rejected"));
  line("delivery.consumed");
  finish();
  await binding.queue;
  expect(binding.syncFailed).toBe(true);
  expect(binding.batch).toHaveLength(1);
  expect(binding.confirmedSession).toBeUndefined();
  append.mockResolvedValueOnce({ ok: true, title: "Upgraded" });
  state.status = "idle";
  await binding.retrySync!();
  expect(append.mock.calls[1]).toEqual(append.mock.calls[0]);
  expect(binding.title).toBe("Upgraded");
  expect(binding.confirmedSession?.streamIndex).toBe(1);
  expect(binding.syncFailed).toBe(false);
});

it("flushes on detach and background idle without resending on finish", async () => {
  const { cleanup, backgroundIdle, binding, line, finish } = harness();
  line();
  cleanup();
  line("turn.settled");
  backgroundIdle();
  finish();
  await binding.queue;
  await jest.runAllTimersAsync();
  expect(append.mock.calls.map(([, rows, options]) => [rows.length, options?.session?.streamIndex]))
    .toEqual([[1, 1], [1, 2]]);
});

it("flushes an event-only pending send without upgrading the title", async () => {
  const { binding, emit, finish, store } = harness();
  binding.pendingMessage = "Waiting";
  emit();
  finish();
  await binding.queue;
  expect(append).toHaveBeenCalledTimes(1);
  expect(traceLiveSync).toHaveBeenCalledWith(store, 1, false);
  expect(binding.pendingMessage).toBe("Waiting");
});

it.each([0, 90])("preserves recovered history hydrated from index %i", async (start) => {
  const { binding, line, finish, store, state } = harness();
  const archived = { type: "turn.started" } as SessionStreamEvent;
  binding.archivedEvents = [archived];
  binding.savedEventCount = 1;
  binding.acknowledgedLiveCount = 1;
  binding.hydratedFromIndex = start;
  binding.eventIndex = binding.confirmedNextIndex = binding.queuedNextIndex = start + 1;
  line();
  await jest.advanceTimersByTimeAsync(250);
  finish();
  await binding.queue;
  if (start === 0) {
    expect(snapshot).toHaveBeenCalledWith("chat", [archived, ...state.events], state.session);
    expect(traceLiveSync).toHaveBeenLastCalledWith(store, 2, true);
  } else {
    expect(snapshot).not.toHaveBeenCalled();
  }
  expect(append).toHaveBeenCalledTimes(1);
  expect(binding.confirmedNextIndex).toBe(start + 2);
  finish();
  line("turn.settled");
  finish();
  await binding.queue;
  expect(snapshot).toHaveBeenCalledTimes(start === 0 ? 1 : 0);
  expect(append).toHaveBeenCalledTimes(2);
  expect(binding.archivedEvents).toEqual([archived, ...state.events]);
  expect(binding.confirmedNextIndex).toBe(start + 3);
});

it("does not sync a temporary chat", async () => {
  const { binding, line, finish } = harness();
  binding.id = null;
  line();
  finish();
  await jest.runAllTimersAsync();
  expect(traceLiveSync).not.toHaveBeenCalled();
});
