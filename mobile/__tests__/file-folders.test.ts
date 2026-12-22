import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { createElement, type ReactNode } from "react";
import { fileFoldersQuery, useFileFolders } from "../src/file-folders";
import { authedJson } from "../src/http";
import { executeAction, queuedActions, replaceReference } from "../src/offline/actions";
import { remapQueries } from "../src/offline/query-cache";
import { putLocal } from "../src/offline/store";

const mockRecords = new Map<string, unknown>();
const mockListeners = new Set<() => void>();
let mockStore = {};
jest.mock("../src/offline/store", () => ({
  currentStore: () => mockStore,
  getLocal: (key: string) => mockRecords.get(key),
  putLocal: (key: string, value: unknown) => {
    mockRecords.set(key, value);
    for (const listener of mockListeners) listener();
  },
  subscribeLocal: (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
}));
jest.mock("../src/http", () => ({ authedJson: jest.fn() }));
jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("node:crypto").randomUUID() }));

const http = jest.mocked(authedJson);
const key = fileFoldersQuery.queryKey;
const empty = { folders: [], placements: [] };

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { refetchOnMount: false, gcTime: Infinity } } });
  client.setQueryData(key, empty);
  const hook = await renderHook(useFileFolders, {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });
  return { client, ...hook };
}

beforeEach(() => {
  mockRecords.clear();
  http.mockReset();
});

test("offline folders survive restart, reject cycles and refuse nonempty deletion", async () => {
  const first = await open();
  let parent!: string;
  let child!: string;
  await act(async () => {
    const model = first.result.current;
    parent = await model.create(" Parent ", null);
    child = await model.create("Child", parent);
    await model.rename(child, "Updated");
    await model.move("note", "doc", child);
    await expect(model.create("  ", null)).rejects.toThrow(/name/);
    await expect(model.move("folder", parent, child)).rejects.toThrow(/contain/);
    await expect(model.remove(parent)).rejects.toThrow(/empty/);
    await expect(model.remove(child)).rejects.toThrow(/empty/);
  });
  expect(queuedActions()).toHaveLength(4);
  await first.unmount();
  const { result } = await open();
  expect(result.current.folders).toEqual([
    { id: parent, name: "Parent", parentId: null },
    { id: child, name: "Updated", parentId: parent },
  ]);
  expect(result.current.folderFor("note", "doc")).toBe(child);
  expect(result.current.folderFor("artifact", "doc")).toBeNull();
  await act(async () => {
    await result.current.move("note", "doc", null);
    await result.current.move("folder", child, null);
    await result.current.remove(parent);
  });
  expect(result.current.folders).toEqual([{ id: child, name: "Updated", parentId: null }]);
  expect(result.current.folderFor("note", "doc")).toBeNull();
  expect(http).not.toHaveBeenCalled();
});

test.each([
  ["note", "temp:note", "note-123"],
  ["artifact", "temp:upload/draft.txt", "artifacts/user/uploads/upload/draft.txt"],
] as const)("replay uses the acknowledged %s ID and preserves later local edits", async (kind, tempId, serverId) => {
  const { result, client } = await open();
  let id!: string;
  await act(async () => {
    id = await result.current.create("Work", null);
    await result.current.move(kind, tempId, id);
    await result.current.rename(id, "Newer");
  });
  expect(result.current.folderFor(kind, tempId)).toBe(id);
  const folders = [{ id, name: "Work", parentId: null }];
  await act(async () => {
    remapQueries(client, tempId, serverId);
    putLocal("outbox", replaceReference(queuedActions(), tempId, serverId));
    client.setQueryData(key, { folders, placements: [] });
  });
  expect(result.current.folderFor(kind, serverId)).toBe(id);
  expect(result.current.folderFor(kind, tempId)).toBe(id);
  http.mockResolvedValueOnce({ folders, placements: [{ kind, id: serverId, folderId: id }] });
  await act(async () => {
    const { op, queueId } = queuedActions()[1]!;
    if (op.kind !== "registered") throw new Error("Missing registered move");
    await executeAction(op, queueId, client);
    putLocal("outbox", queuedActions().slice(2));
  });
  expect(http).toHaveBeenCalledWith("/api/file-folders", {
    method: "POST", json: { action: "move", kind, id: serverId, parentId: id },
  });
  await waitFor(() => expect(result.current.folderFor(kind, serverId)).toBe(id));
  expect(result.current.folders[0]?.name).toBe("Newer");
});

test("an acknowledged document deletion removes stale folder membership", async () => {
  const { client, result } = await open();
  const folders = [{ id: "folder", name: "Work", parentId: null }];
  await act(async () => {
    client.setQueryData(key, { folders, placements: [{ kind: "note", id: "doc", folderId: "folder" }] });
  });
  await waitFor(() => expect(result.current.folderFor("note", "doc")).toBe("folder"));
  await act(async () => putLocal("outbox", [{ op: { kind: "note:delete", id: "doc" } }]));
  expect(result.current.folderFor("note", "doc")).toBeNull();
  http.mockResolvedValueOnce({ folders, placements: [] });
  await act(async () => putLocal("outbox", []));
  await waitFor(() => expect(client.getQueryData(key)).toEqual({ folders, placements: [] }));
  await act(async () => result.current.remove("folder"));
  expect(result.current.folders).toEqual([]);
});

test("a response from a locked account cannot publish to the cache", async () => {
  const { result, client } = await open();
  await act(async () => { await result.current.create("Work", null); });
  const { op, queueId } = queuedActions()[0]!;
  if (op.kind !== "registered") throw new Error("Missing create");
  http.mockImplementationOnce(async () => {
    mockStore = {};
    return { folders: [{ id: "old", name: "Old", parentId: null }], placements: [] };
  });
  await executeAction(op, queueId, client);
  expect(client.getQueryData(key)).toEqual(empty);
  await expect(result.current.create("New", null)).rejects.toThrow(/unlock/i);
});
