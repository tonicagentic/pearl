import { createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { paidActionBlock } from "../src/chat/paid-action";
import type { SQLiteDatabase } from "expo-sqlite";
import { fetchIssues } from "../src/issues-client";
import { postUpdate } from "../src/offline/workspace-actions";
import {
  currentStore,
  eraseStore,
  getLocal,
  initializeDatabase,
  lockStore,
  openStore,
  putLocal,
  searchLocal,
  transaction,
} from "../src/offline/store";
import {
  attachEncryptedQueries,
  remapQueries,
} from "../src/offline/query-cache";
import {
  enqueueAction,
  queuedActions,
  registerAction,
} from "../src/offline/actions";
import {
  nextReplay,
  OfflineMutationProvider,
  useOfflineSyncStatus,
  type QueuedOfflineMutation,
} from "../src/offline-mutation-queue";

// Exercise the production schema, triggers and transactions against SQLite.
// The separate native simulator smoke test checks the actual SQLCipher codec.
const mockLegacy = new Map<string, string>();
// expo's generated Jest stub returns undefined for every UUID.
jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("node:crypto").randomUUID() }));
const mockNetwork = { offline: true, reportNetworkSuccess: jest.fn(), reportNetworkFailure: jest.fn() };
jest.mock("../src/network-status", () => ({ useNetworkStatus: () => mockNetwork }));
const mockDeleteKey = jest.fn(async (_key: string) => {});
jest.mock("../src/eve-transport", () => ({
  AGENT_URL: "https://example.test",
  getAuthCookie: () => "test",
}));
jest.mock("expo-file-system", () => ({
  Paths: { document: "docs", cache: "cache" },
  Directory: class {
    uri: string;
    constructor(...parts: string[]) {
      this.uri = parts.join("/");
    }
    get name() {
      return this.uri.split("/").pop();
    }
    get exists() {
      return mockLegacy.has(`${this.uri}/outbox.json`);
    }
    delete() {
      mockLegacy.delete(`${this.uri}/outbox.json`);
    }
  },
  File: class {
    uri: string;
    constructor(dir: { uri: string } | string, name: string) {
      this.uri = `${typeof dir === "string" ? dir : dir.uri}/${name}`;
    }
    get exists() {
      return mockLegacy.has(this.uri);
    }
    textSync() {
      return mockLegacy.get(this.uri);
    }
    delete() {
      mockLegacy.delete(this.uri);
    }
  },
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: async () => "a".repeat(64),
  deleteItemAsync: (key: string) => mockDeleteKey(key),
}));
jest.mock("../src/local-data-wipe", () => ({
  accountStorageSlug: async () => "legacy",
}));
jest.mock("expo-sqlite", () => {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite")!;
  const dbs = new Map();
  return {
    openDatabaseSync(name: string) {
      if (!dbs.has(name)) dbs.set(name, new DatabaseSync(":memory:"));
      const db = dbs.get(name);
      return {
        closeSync: () => {},
        execSync: (sql: string) => db.exec(sql),
        runSync: (sql: string, ...params: unknown[]) =>
          db.prepare(sql).run(...params),
        getFirstSync: (sql: string, ...params: unknown[]) =>
          sql === "PRAGMA cipher_version"
            ? { cipher_version: "test" }
            : db.prepare(sql).get(...params),
        getAllSync: (sql: string, ...params: unknown[]) =>
          db.prepare(sql).all(...params),
        isInTransactionSync: () => db.isTransaction,
        withTransactionSync: (fn: () => void) => {
          db.exec("BEGIN");
          try {
            fn();
            db.exec("COMMIT");
          } catch (error) {
            db.exec("ROLLBACK");
            throw error;
          }
        },
      };
    },
  };
});

afterEach(() => {
  jest.restoreAllMocks();
  lockStore();
  mockLegacy.clear();
});
const open = (scope: string) =>
  openStore(scope, "test@example.com", () => false);

test("expiry locks work; explicit sign-out removes only this account's key and files", async () => {
  await open("logout");
  putLocal("outbox", [{ queueId: "change" }]);
  lockStore();
  expect(mockDeleteKey).not.toHaveBeenCalled();
  expect(queuedActions()).toEqual([]);
  await open("logout");
  expect(queuedActions()).toHaveLength(1);
  for (const name of ["logout.sqlite", "logout.sqlite-wal", "logout.sqlite-shm", "other.sqlite"]) {
    mockLegacy.set("docs/pearl-private/" + name, "ciphertext");
  }
  eraseStore("logout");
  expect(currentStore()).toBeUndefined();
  expect(mockDeleteKey).toHaveBeenCalledWith("pearl.offline.logout");
  expect([...mockLegacy.keys()]).toEqual(["docs/pearl-private/other.sqlite"]);
});

test("resumes task history after restart and preserves pending local deletes", async () => {
  const page = (id: string, nextCursor: string | null) => ({
    ok: true, json: async () => ({ issues: [{ id, status: "resolved" }], nextCursor }),
  }) as Response;
  const request = jest.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(page("recent", "page 2"))
    .mockRejectedValueOnce(new TypeError("Network request failed"))
    .mockResolvedValueOnce(page("older", null));
  await open("pages");
  await expect(fetchIssues()).rejects.toThrow("Network request failed");
  lockStore();
  await open("pages");
  putLocal("outbox", [{ queueId: "change", op: { kind: "task:delete", id: "recent" } }]);
  const result = await fetchIssues();
  expect(request.mock.calls[2]?.[0]).toContain("cursor=page%202");
  expect(result.issues.map(row => row.id)).toEqual(["older"]);
  expect(getLocal("tasks:download")).toBeUndefined();
});

test("refuses plaintext even if SQLite accepts unknown pragmas", () => {
  const execSync = jest.fn();
  expect(() =>
    initializeDatabase(
      { getFirstSync: () => null, execSync } as unknown as SQLiteDatabase,
      "a".repeat(64),
    ),
  ).toThrow(/encrypted/i);
  expect(execSync).not.toHaveBeenCalled();
});

test.each([true, false])("restart and replay while billingReady=%s never dispatch a paid request", async billingReady => {
  const accountKey = `matrix-${billingReady}`;
  mockNetwork.offline = true;
  const block = () => paidActionBlock({ offline: mockNetwork.offline, billingReady, needsSignup: false });
  const openClient = async () => {
    await open(accountKey);
    const client = new QueryClient();
    attachEncryptedQueries(client);
    const hook = await renderHook(useOfflineSyncStatus, {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client },
          createElement(OfflineMutationProvider, { accountKey }, children)),
    });
    return { hook, client };
  };
  const note = { id: "n", title: "Plan", markdown: "first", updatedAt: "2026-01-01T00:00:00Z" };
  const key = ["notes", note.id];
  let complete!: (response: Response) => void;
  const response = (markdown: string, seconds: number) => ({
    ok: true, json: async () => ({ note: { ...note, markdown, updatedAt: `2026-01-01T00:00:0${seconds}Z` } }),
  }) as Response;
  const requests = jest.spyOn(globalThis, "fetch")
    .mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
    .mockResolvedValueOnce(response("newer", 2));
  const first = await openClient();
  first.client.setQueryData(key, note);
  const edit = (screen: typeof first, markdown: string) => transaction(() => {
    screen.hook.result.current.enqueueMutation({ kind: "note:update", id: note.id, payload: { markdown } });
    screen.client.setQueryData(key, { ...note, markdown });
  });
  expect(block()).toBe("offline");
  await act(async () => edit(first, "offline"));
  await first.hook.unmount();
  lockStore();
  const restored = await openClient();
  expect(restored.client.getQueryData(key)).toMatchObject({ markdown: "offline" });
  expect(requests).not.toHaveBeenCalled();
  mockNetwork.offline = false;
  expect(block()).toBe(billingReady ? null : "billing");
  await restored.hook.rerender({});
  await waitFor(() => expect(requests).toHaveBeenCalledTimes(1));
  await act(async () => edit(restored, "newer"));
  expect(new Set(queuedActions().map(item => item.queueId)).size).toBe(2);
  await act(async () => complete(response("offline", 1)));
  await waitFor(() => expect(queuedActions()).toHaveLength(0));
  expect(restored.client.getQueryData(key)).toMatchObject({ markdown: "newer" });
  expect(requests.mock.calls.map(([url]) => url)).toEqual(Array(2).fill("https://example.test/api/notes/n"));
  expect(requests.mock.calls.map(([, init]) => new Headers(init?.headers).get("if-unmodified-since-ms")))
    .toEqual([0, 1000].map(ms => String(Date.parse(note.updatedAt) + ms)));
  await restored.hook.unmount();
});

test("activity replay advances matching parent edits but never adopts another device's change", async () => {
  const accountKey = "activity";
  mockNetwork.offline = true;
  await open(accountKey);
  const client = new QueryClient();
  attachEncryptedQueries(client);
  const hook = await renderHook(useOfflineSyncStatus, {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client },
        createElement(OfflineMutationProvider, { accountKey }, children)),
  });
  const goal = { id: "g", title: "Ship", updatedAt: new Date(100).toISOString() };
  const project = { id: "p", name: "App", updatedAt: new Date(200).toISOString() };
  client.setQueryData(["goals"], [goal]);
  client.setQueryData(["projects"], [project]);
  await act(async () => {
    await postUpdate(client, "p", "g", "Testing", "ahead");
    hook.result.current.enqueueMutation({ kind: "goal:update", id: "g", payload: { title: "Edited" } });
    hook.result.current.enqueueMutation({ kind: "project:update", id: "p", payload: { name: "Edited" } });
  });
  const response = (body: unknown) => ({ ok: true, json: async () => body }) as Response;
  const requests = jest.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(response({ update: { id: "post", parentVersions: [
      { entity: "goal:g", before: 100, after: 110 },
      { entity: "project:p", before: 201, after: 210 },
    ] } }))
    .mockResolvedValueOnce(response({ goal: { ...goal, updatedAt: new Date(120).toISOString() } }))
    .mockResolvedValueOnce(response({ project: { ...project, updatedAt: new Date(220).toISOString() } }));
  mockNetwork.offline = false;
  await hook.rerender({});
  await waitFor(() => expect(queuedActions()).toHaveLength(0));
  expect(requests.mock.calls.map(([, init]) => new Headers(init?.headers).get("if-unmodified-since-ms")))
    .toEqual([null, "110", "200"]);
  client.setQueryData(["goals"], [goal]);
  expect(getLocal("version:goal:g")).toBe(120);
  await hook.unmount();
});

test("restores pending work only for its account and never removes a broken legacy outbox", async () => {
  const path = "cache/pearl-domain/legacy/outbox.json";
  mockLegacy.set(path, "[");
  await expect(open("first")).rejects.toThrow();
  expect(mockLegacy.has(path)).toBe(true);
  mockLegacy.set(
    path,
    JSON.stringify([{ queueId: "abc", op: { kind: "note:delete", id: "n" } }]),
  );
  await open("first");
  expect(mockLegacy.has(path)).toBe(false);
  expect(queuedActions()).toHaveLength(1);
  lockStore();
  await open("second");
  expect(queuedActions()).toEqual([]);
  lockStore();
  await open("first");
  expect(queuedActions()[0]?.queueId).toBe("abc");
});

test("mutations and searchable documents roll back together and survive a restart", async () => {
  await open("docs");
  registerAction("test:write", async () => {});
  const write = () => {
    putLocal("page:1", { title: "Notes" }, "notes on migrating birds");
    enqueueAction("test:write", "page:1", { id: "1" });
  };
  expect(() =>
    transaction(() => {
      write();
      throw new Error("interrupt");
    }),
  ).toThrow();
  expect(getLocal("page:1")).toBeUndefined();
  expect(queuedActions()).toHaveLength(0);
  transaction(write);
  lockStore();
  await open("docs");
  expect(queuedActions()).toHaveLength(1);
  expect(searchLocal("page:", "migr bird")).toEqual(["page:1"]);
  putLocal("page:1", { title: "New" }, "new page");
  expect(searchLocal("page:", "bird")).toEqual([]);
});

test("remaps relationships, restores a never-opened body and removes deleted search hits", async () => {
  await open("queries");
  const client = new QueryClient();
  attachEncryptedQueries(client);
  client.setQueryData(
    ["notes"],
    [{ id: "n", title: "title", projectId: "temp:p" }],
  );
  client.setQueryData(["notes", "n"], {
    id: "n",
    title: "title",
    markdown: "conifer forest",
    projectId: "temp:p",
  });
  remapQueries(client, "temp:p", "p");
  lockStore();
  await open("queries");
  const restored = new QueryClient();
  attachEncryptedQueries(restored);
  expect(restored.getQueryData(["notes", "n"])).toMatchObject({
    markdown: "conifer forest",
    projectId: "p",
  });
  expect(searchLocal("search:", "forest")).toEqual(["search:note:n"]);
  restored.setQueryData(["notes"], []);
  expect(searchLocal("search:", "forest")).toEqual([]);
});

test("a rejected parent and dependent children cannot block independent edits", () => {
  const entries = [
    {
      op: { kind: "project:create", tempId: "temp:p" },
      failure: { message: "Conflict" },
    },
    {
      op: {
        kind: "note:create",
        tempId: "temp:n",
        payload: { projectId: "temp:p" },
      },
    },
    { op: { kind: "note:update", id: "temp:n" } },
    { op: { kind: "task:delete", id: "unrelated" } },
  ] as QueuedOfflineMutation[];
  expect(nextReplay(entries)).toBe(entries[3]);
});
