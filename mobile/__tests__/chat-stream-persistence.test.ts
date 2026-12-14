import type {
  ClientSessionState,
  SessionStore,
  SessionStoreSnapshot,
  SessionStreamEvent,
} from "eve/client";
import { createChatBinding } from "../src/chat/binding";
import { runActiveStoreEffect } from "../src/chat/store-callbacks";
import { traceLiveSync } from "../src/stream-trace";
import {
  appendChatEvents,
  saveChatSession,
  saveChatSnapshot,
} from "../src/chats-client";

// The shared recovery module resolves its own ESM copy of eve outside mobile.
jest.mock(require.resolve("eve/client", { paths: [__dirname + "/../../lib"] }), () => ({}));
jest.mock("../src/chats-client", () => ({
  appendChatEvents: jest.fn(),
  saveChatSession: jest.fn(),
  saveChatSnapshot: jest.fn(),
}));
jest.mock("../src/stream-trace", () => ({
  traceLiveTick: jest.fn(),
  finishLiveTrace: jest.fn(),
  traceLiveSync: jest.fn(),
}));
jest.mock("../src/live-reply-text", () => ({
  absorbContentDelta: jest.fn(),
  getLiveReplyVersion: () => 0,
  flushLiveReplyPublish: jest.fn(),
  clearLiveReplyText: jest.fn(),
}));
jest.mock("../src/remote-agent-selection", () => ({}));
jest.mock("../src/ephemeral-mode", () => ({}));
jest.mock("../src/connected-agents-client", () => ({}));
jest.mock("../src/chat/prepare-send", () => ({}));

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
    setChats: jest.fn(),
    setActiveChatId: jest.fn(),
    setActiveProjectIdState: jest.fn(),
    setSpokenTurns: jest.fn(),
    setQuickTurns: jest.fn(),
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
  return { store, binding, state, callbacks, line, emit, cursor, finish, cleanup, backgroundIdle };
}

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
