import { act, renderHook } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import type { SessionStore } from "eve/client";
import { ChatsProvider, useChats } from "../src/chat-context";
import { getChat, getChatHistory, markChatRead, type ActiveChat } from "../src/chats-client";

let mockOffline = false;
let mockSignedIn = true;
const mockResume = jest.fn(async (_session: string) => {});
const mockStop = jest.fn();
const mockCancel = jest.fn();
jest.mock("eve/client", () => ({
  SessionStore: class {
    snapshot;
    constructor({ initialSession }: { initialSession?: { sessionId: string } }) {
      this.snapshot = { session: initialSession, events: [], messages: [], status: "idle", view: {} };
    }
    subscribe = () => () => {};
    setCallbacks = (callbacks: object) => Object.assign(this, { callbacks });
    observe = () => mockStop;
    resume = () => mockResume(this.snapshot.session!.sessionId);
    cancel = () => mockCancel();
  },
}));
jest.mock(require.resolve("eve/client", { paths: [__dirname + "/../../lib"] }), () => ({}));
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
jest.mock("../src/auth", () => ({ useAuth: () => ({ signedIn: mockSignedIn }) }));
jest.mock("../src/network-status", () => ({ useNetworkStatus: () => ({ offline: mockOffline }) }));
jest.mock("../src/chats-client", () => ({
  getChat: jest.fn(),
  getChatHistory: jest.fn(),
  listChats: async () => ({ chats: [], nextCursor: null }),
  markChatRead: jest.fn(async () => {}),
}));
jest.mock("../src/offline/history", () => ({
  savedHistory: () => [], subscribeHistory: () => () => {},
  reconcileHistory: (rows: unknown[]) => rows, refreshHistory: jest.fn(),
}));
jest.mock("../src/offline/store", () => ({}));
jest.mock("../src/query-client", () => ({}));
jest.mock("../src/goals-client", () => ({}));
jest.mock("../src/projects-client", () => ({}));
jest.mock("../src/issues-client", () => ({}));
jest.mock("../src/message-projection", () => ({ hasPendingAction: () => false }));
jest.mock("../src/eve-transport", () => ({}));
jest.mock("../src/http", () => ({}));
jest.mock("../src/connected-agents-client", () => ({}));
jest.mock("@/components/home/home-overview-context", () => ({ setHomeOverviewPage: jest.fn() }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "id" }));

const chat = (id: string, sessionId = id) => ({
  id, title: id, events: [], session: { sessionId, streamIndex: 0 }, spokenTurns: [],
  quickTurns: [], pendingUserMessage: null, nextEventIndex: 0, hydratedFromIndex: 0,
} as unknown as ActiveChat);
const load = jest.mocked(getChat);
const callbacks = (store: SessionStore) =>
  (store as unknown as { callbacks: Parameters<SessionStore["setCallbacks"]>[0] }).callbacks;

let change: (state: AppStateStatus) => void;
const initialState = AppState.currentState;
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockSignedIn = true;
  mockOffline = false;
  load.mockImplementation(async (id) => chat(id));
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, "addEventListener").mockImplementation((event, listener) => {
    if (event === "change") listeners.add(listener);
    return { remove: () => { listeners.delete(listener); } };
  });
  change = (state) => listeners.forEach((listener) => listener(state));
  AppState.currentState = "active";
});
afterEach(() => {
  AppState.currentState = initialState;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test("first attach retries quietly; push, offline and foreground share its lifecycle", async () => {
  const { result, rerender, unmount } = await renderHook(() => useChats(), { wrapper: ChatsProvider });
  mockResume.mockRejectedValueOnce(new Error("Network request failed"));
  await act(async () => { await result.current.selectChat("a"); });
  expect(markChatRead).not.toHaveBeenCalled();
  await act(async () => {
    result.current.resumeChatFromPush("a");
    await jest.advanceTimersByTimeAsync(250);
  });
  expect(mockResume.mock.calls).toEqual([["a"], ["a"]]);
  expect(mockStop).toHaveBeenCalledTimes(2);
  expect(markChatRead).toHaveBeenCalledTimes(1);
  const writer = result.current.store;
  await act(async () => {
    callbacks(writer).onError!(Object.assign(new Error("Timed out"), { name: "MODEL_CALL_FAILED" }));
  });
  expect(mockResume).toHaveBeenCalledTimes(2);
  mockOffline = true;
  await rerender({});
  await act(async () => {
    callbacks(writer).onError!(new Error("Network request failed"));
    result.current.resumeChatFromPush("a");
  });
  expect(mockResume).toHaveBeenCalledTimes(2);
  mockOffline = false;
  await rerender({});
  expect(mockResume).toHaveBeenCalledTimes(3);
  await act(async () => {
    change("background");
    change("active");
    result.current.resumeChatFromPush("a");
  });
  expect(mockResume).toHaveBeenCalledTimes(4);
  expect(mockStop).toHaveBeenCalledTimes(4);
  await unmount();
  expect(mockCancel).not.toHaveBeenCalled();
});

test("reopen revalidates before resuming and stale callbacks cannot mark another chat read", async () => {
  const { result, unmount } = await renderHook(() => useChats(), { wrapper: ChatsProvider });
  await act(async () => { await result.current.selectChat("a"); });
  const old = callbacks(result.current.store);
  await act(async () => { await result.current.selectChat("b"); });
  load.mockResolvedValueOnce(chat("a", "replacement"));
  await act(async () => { await result.current.selectChat("a"); });
  expect(result.current.store.snapshot.session?.sessionId).toBe("replacement");
  expect(mockResume.mock.calls).toEqual([["a"], ["b"], ["replacement"]]);
  await act(async () => { old.onError!(new Error("Network request failed")); });
  expect(mockResume).toHaveBeenCalledTimes(3);
  let finish!: (row: ActiveChat) => void;
  load.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await act(async () => { result.current.resumeChatFromPush("a"); });
  await act(async () => { await result.current.selectChat("b"); });
  await act(async () => { finish(chat("a", "too-late")); });
  expect(result.current.activeChatId).toBe("b");
  expect(markChatRead).toHaveBeenCalledTimes(4);
  expect(mockResume).toHaveBeenCalledTimes(4);
  await unmount();
});

test("evicted push catches up once without selecting or marking read; sign-out fences late hydration", async () => {
  const { result, rerender, unmount } = await renderHook(() => useChats(), { wrapper: ChatsProvider });
  load.mockRejectedValueOnce(new Error("Network request failed"));
  await act(async () => {
    result.current.resumeChatFromPush("bg");
    result.current.resumeChatFromPush("bg");
    await jest.advanceTimersByTimeAsync(250);
  });
  expect(load).toHaveBeenCalledTimes(2);
  expect(mockResume.mock.calls).toEqual([["bg"]]);
  expect(markChatRead).not.toHaveBeenCalled();
  expect(mockStop).toHaveBeenCalledTimes(1);
  expect(result.current.activeChatId).toBeNull();
  let finish!: (row: ActiveChat) => void;
  load.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await act(async () => { result.current.resumeChatFromPush("late"); });
  mockSignedIn = false;
  await rerender({});
  await act(async () => { finish(chat("late")); });
  expect(mockResume).toHaveBeenCalledTimes(1);
  expect(mockCancel).not.toHaveBeenCalled();
  await unmount();
});

test("a waiting turn survives navigation, then releases observation on idle catch-up", async () => {
  const { result, unmount } = await renderHook(() => useChats(), { wrapper: ChatsProvider });
  await act(async () => { await result.current.selectChat("question"); });
  const writer = result.current.store;
  Object.assign(writer.snapshot, {
    status: "busy",
    view: { session: { latestTurnId: "t" }, turns: { t: { status: "paused" } } },
  });
  await act(async () => { await result.current.reconnect(writer); });
  await act(async () => { await result.current.selectChat("other"); });
  expect(mockStop).toHaveBeenCalledTimes(2); // Only the two initial, idle reads.
  Object.assign(writer.snapshot, { status: "idle", view: {} });
  await act(async () => { result.current.resumeChatFromPush("question"); });
  expect(mockStop).toHaveBeenCalledTimes(3);
  expect(result.current.activeChatId).toBe("other");
  expect(markChatRead).toHaveBeenLastCalledWith("other");
  await unmount();
  expect(mockCancel).not.toHaveBeenCalled();
});

test("history retries the same cursor, skips empty pages and ignores a late page after navigation", async () => {
  const { result, unmount } = await renderHook(() => useChats(), { wrapper: ChatsProvider });
  load.mockResolvedValueOnce({
    ...chat("long"), nextEventIndex: 300, hydratedFromIndex: 200, hasOlder: true,
    archive: [{ id: "event:202", role: "user", text: "again" }], transcript: [],
  });
  await act(async () => { await result.current.selectChat("long"); });
  const store = result.current.store;
  const history = () => result.current.readOlderTranscript!(store);
  const more = () => result.current.loadOlderMessages!(store);
  const page = jest.mocked(getChatHistory);
  page.mockRejectedValueOnce(new Error("offline"));
  await act(async () => { await more(); });
  expect(history()).toMatchObject({ hasOlder: true, loading: false });
  page.mockResolvedValueOnce({ events: [], turns: [], nextBeforeIndex: 150, hasOlder: true })
    .mockResolvedValueOnce({ events: [], turns: [{ id: "event:99", role: "user", text: "again" }],
      nextBeforeIndex: 90, hasOlder: true });
  await act(async () => { await more(); });
  expect(page.mock.calls).toEqual([["long", 200], ["long", 200], ["long", 150]]);
  expect(history().messages.map(row => row.id)).toEqual(["event:99", "event:202"]);
  let resolve!: (page: Awaited<ReturnType<typeof getChatHistory>>) => void;
  page.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  let pending!: Promise<void>;
  await act(async () => { pending = more(); });
  await act(async () => { await result.current.selectChat("other"); });
  await act(async () => {
    resolve({ events: [], turns: [{ id: "event:0", role: "user", text: "stale" }],
      nextBeforeIndex: 0, hasOlder: false });
    await pending;
  });
  expect(history().messages.map(row => row.id)).toEqual(["event:99", "event:202"]);
  expect(history().loading).toBe(false);
  expect(result.current.store.snapshot.events).toEqual([]);
  await unmount();
});
