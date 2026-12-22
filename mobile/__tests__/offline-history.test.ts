import { QueryClient } from "@tanstack/react-query";
import type { SessionStore } from "eve/client";
import { act, renderHook } from "@testing-library/react-native";
import { ChatsProvider, useChats } from "@/src/chat-context";
import { runActiveStoreEffect } from "@/src/chat/store-callbacks";
import type { ChatBinding } from "@/src/chat/binding";
import { getAuthCookie } from "@/src/eve-transport";
import { historyEventTurns } from "../../lib/chat/offline-history";
import { authedJson, authedVoid, HttpError } from "@/src/http";
import { executeAction, queuedActions } from "@/src/offline/actions";
import {
  cacheHistoryWorkMode, queueHistoryEdit, readHistory, reconcileHistory, savedHistory, searchHistory, syncHistory,
} from "@/src/offline/history";
import { putLocal } from "@/src/offline/store";
import { searchSavedWorkspace, searchWorkspace } from "@/src/search-client";
import { searchChats } from "@/src/chats-client";

const mockRecords = new Map<string, { value: unknown; body: string }>();
const mockClient = new QueryClient();
let mockScope = {};
let mockOffline = true;

jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"), useQueryClient: () => mockClient,
}));
jest.mock("@/src/auth", () => ({ useAuth: () => ({ signedIn: true }) }));
jest.mock("@/src/network-status", () => ({ useNetworkStatus: () => ({ offline: mockOffline }) }));
jest.mock("@/src/query-client", () => ({}));
jest.mock("@/src/goals-client", () => ({}));
jest.mock("@/src/projects-client", () => ({}));
jest.mock("@/src/issues-client", () => ({}));
jest.mock("@/src/message-projection", () => ({ hasPendingAction: () => false }));
jest.mock("../../lib/chat/eve-session-recovery", () => ({}));
jest.mock("@/src/chat/store-callbacks", () => ({ runActiveStoreEffect: jest.fn() }));
jest.mock("@/src/chat/build-store", () => ({
  buildStore: ({ bindings, chat, touchRetained }: Parameters<typeof import("@/src/chat/build-store").buildStore>[0]) => {
    const { createChatBinding } = jest.requireActual("@/src/chat/binding");
    const store = {
      snapshot: { events: [], messages: [], status: "idle" },
      subscribe: () => () => {}, cancel: async () => {},
    } as unknown as SessionStore;
    bindings.set(store, createChatBinding({
      id: null, nextEventIndex: 0, hydratedFromIndex: 0, ...chat,
    }));
    if (chat) touchRetained(chat.id, store);
    return store;
  },
}));
jest.mock("@/src/offline/store", () => ({
  currentStore: () => mockScope,
  subscribeLocal: () => () => {},
  hasStore: () => true,
  getLocal: (key: string) => mockRecords.get(key)?.value,
  listLocal: (prefix: string) => [...mockRecords].filter(([key]) => key.startsWith(prefix))
    .map(([key, entry]) => ({ key, value: entry.value })),
  putLocal: (key: string, value: unknown, body = "") =>
    mockRecords.set(key, { value: JSON.parse(JSON.stringify(value)), body }),
  removeLocal: (key: string) => mockRecords.delete(key),
  searchLocal: (prefix: string, text: string) =>
    [...mockRecords].filter(([key, entry]) => key.startsWith(prefix) && entry.body.includes(text))
      .map(([key]) => key),
  transaction: (fn: () => unknown) => fn(),
}));
jest.mock("@/src/eve-transport", () => ({ getAuthCookie: jest.fn(() => "current") }));
jest.mock("@/src/session-store", () => ({}));
jest.mock("@/src/http", () => ({
  ...jest.requireActual("@/src/http"),
  authedJson: jest.fn(),
  authedVoid: jest.fn(),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => "mutation" }));

const row = {
  id: "a", title: "Research", updatedAt: "2026-10-01", mode: "durable",
  workMode: "researcher",
  projectId: null, customAgentId: null, builtinSpecialistKey: null, revision: "1",
};
const text = (id: string, body: string) => ({
  id, turns: [{ role: "assistant", id: `line:${id}`, text: body, jobHandoff: "private" }],
});
const request = jest.mocked(authedJson);
const run = () => syncHistory(new AbortController().signal);

beforeEach(() => {
  mockOffline = true;
  mockRecords.clear();
  request.mockReset();
  jest.mocked(authedVoid).mockReset();
});

test("only user parts, imported turns, and finished public replies are archived", () => {
  const imported = [
    { role: "user", id: "quick:a:0", text: "quick question" },
    { role: "assistant", id: "live:a:1", text: "voice answer" },
  ];
  expect(historyEventTurns({ type: "delivery.consumed", data: {
    history: imported,
    parts: [
      { type: "file", url: "private" },
      { type: "text", text: "[mobile-attachment:private]" },
      { type: "text", text: "[Attached PDF: private]" },
      { type: "text", text: "a user question" },
    ],
  } }, 2)).toEqual([...imported, { id: "event:2", role: "user", text: "a user question" }]);
  expect(historyEventTurns({
    type: "content.completed", data: { kind: "text", phase: "reply", value: "final" },
  }, 3)).toEqual([{ id: "event:3", role: "assistant", text: "final" }]);
  for (const [type, kind, phase] of [
    ["content.completed", "reasoning", "reply"], ["content.completed", "text", "narration"],
    ["call.settled", "text", "reply"], ["content.delta", "text", "reply"],
    ["interaction.opened", "text", "reply"],
  ]) expect(historyEventTurns({ type, data: { kind, phase, value: "private" } }, 4)).toEqual([]);
});

test("backfills all manifest and text pages without raw session data; local search needs no network", async () => {
  const next = { id: "a", source: 0, position: 2501 };
  request
    .mockResolvedValueOnce({ chats: [{ ...row, session: "private", pendingUserMessage: "private" }], nextCursor: "a" })
    .mockResolvedValueOnce({ chunks: [text("a", "ancient")], nextCursor: next })
    .mockResolvedValueOnce({ chunks: [text("a", "recent")], nextCursor: null })
    .mockResolvedValueOnce({ chats: [{ ...row, id: "b", mode: "quick" }], nextCursor: null })
    .mockResolvedValueOnce({ chunks: [text("b", "spoken")], nextCursor: null });
  await run();
  expect(request.mock.calls[2]?.[1]?.json).toMatchObject({ kind: "text", cursor: next });
  expect(request.mock.calls[3]?.[1]?.json).toMatchObject({ kind: "list", cursor: "a" });
  expect(readHistory("a")?.turns.map((line) => line.text)).toEqual(["ancient", "recent"]);
  expect(JSON.stringify([...mockRecords])).not.toContain("private");
  expect(savedHistory()).toHaveLength(2);
  expect(await searchChats("ancient", true)).toMatchObject([{ id: "a", snippet: "ancient" }]);
  putLocal("search:note:x", { kind: "note", id: "x", title: "Notes" }, "spoken memo");
  expect(searchSavedWorkspace("spoken")).toMatchObject([
    { id: "b", mode: "quick" }, { kind: "note", mobileHref: "/notes/x" },
  ]);
  expect(request).toHaveBeenCalledTimes(5);
});

test("offline search finds quotes and saved file bodies without duplicate file hits", () => {
  putLocal("quote:q/1", { id: "q/1", text: "Read the itinerary" }, "Read the itinerary");
  putLocal("artifact-row:Trips/day one.md", { basename: "day one.md", kind: "file" }, "day one");
  putLocal("artifact-text:Trips/day one.md", { content: "itinerary" }, "day one itinerary");
  expect(searchSavedWorkspace("itinerary")).toMatchObject([
    { kind: "quote", mobileHref: "/settings/quotes?item=q%2F1" },
    { kind: "file", mobileHref: "/library?kind=files&item=Trips%2Fday%20one.md" },
  ]);
  expect(searchSavedWorkspace("day one")).toHaveLength(1);
  expect(request).not.toHaveBeenCalled();
});

test("online quote hits from older servers still open the matching profile item", async () => {
  const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(
    Response.json({ results: [{ kind: "quote", id: "a & b", href: "/library", mobileHref: "/library" }] }),
  );
  try {
    expect(await searchWorkspace("itinerary")).toMatchObject([
      { kind: "quote", href: "/library", mobileHref: "/settings/quotes?item=a%20%26%20b" },
    ]);
  } finally {
    fetchSpy.mockRestore();
  }
});

test("offline task search targets the canonical Goals-tab detail route", () => {
  putLocal(
    "search:task:t1",
    { kind: "task", id: "t1", title: "Scheduled review" },
    "scheduled review",
  );
  expect(searchSavedWorkspace("scheduled")).toMatchObject([
    { kind: "task", mobileHref: "/tasks/t1" },
  ]);
});

async function seed() {
  request.mockResolvedValueOnce({ chats: [row], nextCursor: null })
    .mockResolvedValueOnce({ chunks: [text("a", "original")], nextCursor: null });
  await run();
}

test("a late manifest cannot replace a newer work mode with an earlier selection", async () => {
  await seed();
  request.mockResolvedValueOnce({ chats: [row], nextCursor: null });
  const sync = run();
  cacheHistoryWorkMode("a", "auto");
  await sync;
  expect(readHistory("a")?.row.workMode).toBe("auto");
  expect(request).toHaveBeenCalledTimes(3);
});

test("cold offline provider opens a saved thread without a network read, writer, or pending send", async () => {
  await seed();
  const network = jest.spyOn(global, "fetch").mockRejectedValue(new Error("offline"));
  try {
    const { result, unmount } = await renderHook(() => useChats(), { wrapper: ChatsProvider });
    expect(result.current.chats).toMatchObject([{ id: "a" }]);
    jest.mocked(runActiveStoreEffect).mockClear();
    await act(async () => { expect(await result.current.selectChat("a")).toBe(true); });
    expect(result.current.savedTranscript).toMatchObject([{ text: "original" }]);
    expect(result.current.activeWorkMode).toBe("researcher");
    expect(result.current.workModeLocked).toBe(true);
    expect(result.current.pendingMessage).toBeNull();
    expect(runActiveStoreEffect).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
    await unmount();
  } finally {
    network.mockRestore();
  }
});

test("a specialist can switch to Auto, retain its origin offline, and recover from a failed PATCH", async () => {
  mockOffline = false;
  const specialist = { ...row, builtinSpecialistKey: "researcher" };
  request.mockResolvedValueOnce({ chats: [specialist], nextCursor: null })
    .mockResolvedValueOnce({ chunks: [text("a", "saved")], nextCursor: null });
  await run();
  const network = jest.spyOn(global, "fetch").mockImplementation(async (url) => ({
    ok: true,
    headers: { get: () => "application/json" },
    json: async () => String(url).endsWith("/chats/a")
      ? { chat: specialist }
      : { chats: [], nextCursor: null },
  } as Response));
  try {
    const { result, unmount } = await renderHook(() => useChats(), { wrapper: ChatsProvider });
    await act(async () => { await result.current.selectChat("a"); });
    expect(result.current.activeWorkMode).toBe("researcher");
    request.mockResolvedValueOnce({ workMode: "auto" });
    await act(async () => { await result.current.setActiveWorkMode("auto"); });
    expect(request).toHaveBeenLastCalledWith("/api/chats/a", {
      method: "PATCH", json: { workMode: "auto" },
    });
    expect(savedHistory("researcher")).toMatchObject([{ id: "a", workMode: "auto" }]);
    request.mockRejectedValueOnce(new Error("offline"));
    await act(async () => { await expect(result.current.setActiveWorkMode("mail")).rejects.toThrow("offline"); });
    expect(result.current.activeWorkMode).toBe("auto");
    expect(request).toHaveBeenCalledTimes(4);
    await unmount();
  } finally {
    network.mockRestore();
  }
});

test("an earlier delivery does not hide an unconfirmed follow-up after reopening", async () => {
  mockOffline = false;
  const network = jest.spyOn(global, "fetch").mockImplementation(async (url) => ({
    ok: true,
    headers: { get: () => "application/json" },
    json: async () => String(url).endsWith("/chats/a")
      ? { chat: { ...row, events: [{ type: "delivery.consumed" }], pendingUserMessage: "follow-up" } }
      : { chats: [], nextCursor: null },
  } as Response));
  try {
    const { result, unmount } = await renderHook(() => useChats(), { wrapper: ChatsProvider });
    await act(async () => { expect(await result.current.selectChat("a")).toBe(true); });
    expect(result.current.pendingMessage).toBe("follow-up");
    await unmount();
  } finally {
    network.mockRestore();
  }
});

test("old cached transcripts deduplicate imported ids but not repeated words", async () => {
  await seed();
  const question = { id: "quick:a:1", role: "user", text: "Again" };
  const answer = { id: "live:a:2", role: "assistant", text: "Again" };
  putLocal("history:text:a", [question, answer, question, answer]);
  expect(readHistory("a")?.turns).toEqual([question, answer]);
});

test("denied message cleanup waits for its marker and never crosses sessions", async () => {
  const { result, unmount } = await renderHook(() => useChats(), { wrapper: ChatsProvider });
  const { bindings, store } = jest.mocked(runActiveStoreEffect).mock.calls.at(-1)![0];
  let finishWrite!: () => void;
  const binding = {
    id: "thread", pendingMessage: "first", sendPrepared: true,
    queue: new Promise<void>(resolve => { finishWrite = resolve; }),
  } as ChatBinding;
  bindings.set(store, binding);
  await act(async () => { result.current.clearPendingMessage(store, "denied"); });
  expect(binding.pendingMessage).toBeNull();
  expect(authedVoid).not.toHaveBeenCalled();
  finishWrite();
  await binding.queue;
  expect(authedVoid).toHaveBeenCalledWith("/api/chats/thread/sync", {
    method: "POST", json: { deniedPendingMessage: "first" },
  });
  binding.pendingMessage = "second";
  await act(async () => {
    result.current.clearPendingMessage(store, "denied");
    jest.mocked(getAuthCookie).mockReturnValueOnce("different session");
    await binding.queue;
  });
  expect(authedVoid).toHaveBeenCalledTimes(1);
  await unmount();
});

test("interruption, abort or account switch never replaces a saved copy or prunes unseen rows", async () => {
  await seed();
  request.mockResolvedValueOnce({ chats: [], nextCursor: "b" })
    .mockRejectedValueOnce(new Error("offline"));
  await expect(run()).rejects.toThrow("offline");
  expect(readHistory("a")?.turns[0]?.text).toBe("original");
  const controller = new AbortController();
  for (const invalidate of [() => controller.abort(), () => { mockScope = {}; }]) {
    request.mockResolvedValueOnce({ chats: [{ ...row, revision: "2" }], nextCursor: null })
      .mockImplementationOnce(async () => {
        invalidate();
        return { chunks: [text("a", "partial")], nextCursor: null };
      });
    await syncHistory(controller.signal.aborted ? new AbortController().signal : controller.signal);
    expect(readHistory("a")?.turns[0]?.text).toBe("original");
  }
  request.mockResolvedValueOnce({ chats: [], nextCursor: null });
  await run();
  expect(searchHistory("original")).toHaveLength(0);
});

test("queued edits survive stale sync, update the index, and replay in order including an already-deleted row", async () => {
  await seed();
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const project = ["projects", "p"];
  client.setQueryData(project, { project: { id: "p" }, chats: [] });
  client.setQueryData(["jobs"], { pages: [{ chats: [row] }] });
  queueHistoryEdit("a", { kind: "rename", title: "Renamed" }, undefined, client);
  queueHistoryEdit("a", { kind: "move", projectId: "p" }, undefined, client);
  expect(readHistory("a")?.row.workMode).toBe("researcher");
  expect(client.getQueryData(project)).toMatchObject({ chats: [{ id: "a", title: "Renamed" }] });
  expect(client.getQueryData(["jobs"])).toMatchObject({ pages: [{ chats: [{ projectId: "p" }] }] });
  expect(searchHistory("Research")).toHaveLength(0);
  expect(searchHistory("Renamed")).toMatchObject([{ projectId: "p" }]);
  expect(reconcileHistory([row])).toMatchObject([{ projectId: "p", title: "Renamed" }]);
  queueHistoryEdit("a", { kind: "delete" }, undefined, client);
  expect(client.getQueryData(project)).toMatchObject({ chats: [] });
  expect(client.getQueryData(["jobs"])).toMatchObject({ pages: [{ chats: [] }] });
  request.mockResolvedValueOnce({ chats: [row], nextCursor: null });
  await run();
  expect(savedHistory()).toEqual([]);
  expect(searchHistory("original")).toEqual([]);
  expect(reconcileHistory([row])).toEqual([]);
  jest.mocked(authedVoid).mockResolvedValueOnce().mockResolvedValueOnce()
    .mockRejectedValueOnce(new HttpError("gone", 404, null));
  for (const item of queuedActions()) {
    if (item.op.kind === "registered") await executeAction(item.op, item.queueId, client);
  }
  expect(jest.mocked(authedVoid).mock.calls.map(([, options]) => options)).toEqual([
    { method: "PATCH", json: { title: "Renamed" } },
    { method: "PATCH", json: { projectId: "p" } },
    { method: "DELETE" },
  ]);
});
