import { onlineManager, QueryClient } from "@tanstack/react-query";
import {
  artifactBytes, deleteArtifact, fetchArtifactText, keepArtifactOffline, listArtifacts,
  localArtifactText, localLibrary, saveArtifactText, uploadArtifact,
} from "@/src/artifacts-client";
import { fetchChatFileContent, saveChatFile } from "@/src/chat-files";
import { authedFetch, authedJson, authedVoid, HttpError } from "@/src/http";
import { mediaBytes, seedMediaCache } from "@/src/media-disk-cache";
import { executeAction, queuedActions } from "@/src/offline/actions";
import { cacheBytes, fileInfo } from "@/src/offline/file-cache";
import { syncFiles } from "@/src/offline/files";
import { createQuote, deleteQuote, listQuotes, updateQuote } from "@/src/quotes-client";

const mockRecords = new Map<string, unknown>();
const mockBytes = new Map<string, Uint8Array>();
let mockScope = {};
jest.mock("@/src/offline/store", () => ({
  currentStore: () => mockScope,
  hasStore: () => true,
  getLocal: (key: string) => mockRecords.get(key),
  listLocal: (prefix: string) => [...mockRecords].filter(([key]) => key.startsWith(prefix))
    .map(([key, value]) => ({ key, value })),
  putLocal: (key: string, value: unknown) => mockRecords.set(key, JSON.parse(JSON.stringify(value))),
  removeLocal: (key: string) => mockRecords.delete(key),
  getBytes: (key: string) => mockBytes.get(key),
  putBytes: (key: string, data: Uint8Array) => mockBytes.set(key, data),
  removeBytes: (key: string) => mockBytes.delete(key),
  transaction: (fn: () => unknown) => fn(),
}));
jest.mock("@/src/eve-transport", () => ({ AGENT_URL: "https://example.test" }));
jest.mock("@/src/session-store", () => ({}));
jest.mock("@/src/http", () => ({
  ...jest.requireActual("@/src/http"),
  authedFetch: jest.fn(), authedJson: jest.fn(), authedVoid: jest.fn(),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => "test-id" }));
const http = jest.mocked(authedJson);
const download = jest.mocked(authedFetch);
const client = new QueryClient();
const bytes = new Uint8Array([123, 0, 254]);
const row = (pathname: string, uploadedAt = "1") => ({ pathname, basename: pathname, uploadedAt, size: 3 });
const library = { artifacts: [row("a.md"), row("b.pdf"), row("c.png"), row("d.docx")], projectLinks: [] };
const sync = () => syncFiles(new AbortController().signal, client);
async function replay(index: number) {
  const action = queuedActions()[index]!;
  if (action.op.kind !== "registered") throw new Error("Missing handler.");
  return executeAction(action.op, action.queueId, client);
}

beforeEach(() => {
  mockRecords.clear();
  mockBytes.clear();
  client.clear();
  onlineManager.setOnline(true);
  jest.resetAllMocks();
  http.mockImplementation(async (url) => url.startsWith("/api/quotes") ? { quotes: [] } : library);
  download.mockImplementation(async () => ({
    ok: true, text: async () => "full body", arrayBuffer: async () => bytes.buffer,
  }) as Response);
});
afterEach(() => onlineManager.setOnline(true));

test("sync downloads text only; pin and open download once, then read offline", async () => {
  await sync();
  expect(download).toHaveBeenCalledTimes(1);
  expect(localArtifactText("a.md")).toBe("full body");
  await keepArtifactOffline("b.pdf", true);
  await artifactBytes("c.png");
  await sync();
  expect(download).toHaveBeenCalledTimes(3);
  onlineManager.setOnline(false);
  expect(await artifactBytes("b.pdf")).toEqual(bytes);
  expect(await artifactBytes("c.png")).toEqual(bytes);
  await expect(artifactBytes("d.docx")).rejects.toThrow("available offline");
  expect(fileInfo("artifact:b.pdf")?.pinned).toBe(true);
  expect(download).toHaveBeenCalledTimes(3);
});

test("stale list and body cannot overwrite an offline edit or restore a deletion", async () => {
  await listArtifacts();
  download.mockImplementationOnce(async () => {
    await saveArtifactText("a.md", "edited");
    return { ok: true, text: async () => "old" } as Response;
  });
  expect(await fetchArtifactText("a.md")).toBe("edited");
  await deleteArtifact("c.png");
  await sync();
  expect(localLibrary().artifacts.map((item) => item.pathname)).not.toContain("c.png");
  expect(localArtifactText("a.md")).toBe("edited");
  await replay(0);
  expect(authedVoid).toHaveBeenCalledWith("/api/artifacts/content", {
    method: "PUT", json: { pathname: "a.md", content: "edited" },
  });
});

test("eviction excludes pinned and pending bytes; replay remaps the upload without losing a new edit", async () => {
  await keepArtifactOffline("pin.pdf", true);
  await uploadArtifact("draft.txt", new TextEncoder().encode("first"), client);
  const temp = localLibrary().artifacts[0]!.pathname;
  await saveArtifactText(temp, "second");
  for (let n = 0; n < 251; n++) cacheBytes(`other:${n}`, bytes);
  expect(mockBytes.get("artifact:pin.pdf")).toEqual(bytes);
  expect(mockBytes.has("other:0")).toBe(false);
  expect(mockBytes.has(`artifact:${temp}`)).toBe(true);
  expect(JSON.stringify(queuedActions()[0])).not.toContain("first");
  http.mockResolvedValueOnce({ pathname: "server/draft.txt" });
  const mapping = { tempId: temp, serverId: "server/draft.txt" };
  expect(await replay(0)).toEqual(mapping);
  expect(await replay(0)).toEqual(mapping);
  expect(localArtifactText(temp)).toBe("second");
  expect(localArtifactText(mapping.serverId)).toBe("second");
  expect(mockBytes.has(`artifact:${temp}`)).toBe(false);
});

test("quote CRUD is immediately visible globally and in chat; delete replay tolerates 404", async () => {
  onlineManager.setOnline(false);
  const saved = await createQuote({ text: "  saved  ", chatId: "chat" });
  const edited = await updateQuote(saved, "new");
  expect(await listQuotes("chat")).toEqual([edited]);
  expect(await listQuotes("other")).toEqual([]);
  expect(http).not.toHaveBeenCalled();
  onlineManager.setOnline(true);
  expect(await listQuotes()).toEqual([edited]);
  http.mockResolvedValueOnce({ quote: saved });
  await replay(0);
  expect(client.getQueryData(["quotes", "chat", "chat"])).toEqual([edited]);
  await replay(1);
  await deleteQuote(saved.id);
  http.mockResolvedValueOnce({ quotes: [saved] });
  expect(await listQuotes()).toEqual([]);
  jest.mocked(authedVoid).mockRejectedValueOnce(new HttpError("Missing", 404, null));
  await expect(replay(2)).resolves.toBeUndefined();
});

test("chat edits honor workspace path aliases and survive offline reads", async () => {
  const files = [{ id: "one", path: "/workspace/report.md", version: 1 }];
  http.mockResolvedValue({ files });
  expect(await fetchChatFileContent("a", "report.md")).toBe("full body");
  onlineManager.setOnline(false);
  expect(await saveChatFile("a", "report.md", "offline")).toBe(true);
  expect(await fetchChatFileContent("a", "/workspace/report.md")).toBe("offline");
  expect(await fetchChatFileContent("b", "report.md")).toBeNull();
  onlineManager.setOnline(true);
  expect(await fetchChatFileContent("a", "report.md")).toBe("offline");
  await replay(0);
  expect(authedVoid).toHaveBeenCalledWith("/api/chats/a/files", {
    method: "PUT", json: { path: "/workspace/report.md", content: "offline" },
  });
});

test("a late response never writes to the next account", async () => {
  const loading = artifactBytes("a.pdf");
  mockScope = {};
  await expect(loading).rejects.toThrow("cancelled");
  expect(mockBytes.size).toBe(0);
});

test("pinned versions refresh automatically but opened-only bytes wait for reopen", async () => {
  await sync();
  await keepArtifactOffline("b.pdf", true);
  await artifactBytes("c.png");
  download.mockClear();
  http.mockImplementation(async (url) => url === "/api/quotes" ? { quotes: [] } : {
    artifacts: [row("b.pdf", "2"), row("c.png", "2")], projectLinks: [],
  });
  await sync();
  expect(download).toHaveBeenCalledTimes(1);
  expect(fileInfo("artifact:b.pdf")).toMatchObject({ pinned: true, version: "2" });
  expect(fileInfo("artifact:c.png")?.version).toBe("1");
  await artifactBytes("c.png");
  expect(fileInfo("artifact:c.png")?.version).toBe("2");
});

test("queued deletion does not erase bytes needed by an earlier upload", async () => {
  await uploadArtifact("invoice.pdf", bytes, client);
  const temp = localLibrary().artifacts[0]!.pathname;
  await deleteArtifact(temp);
  http.mockRejectedValueOnce(new Error("offline"));
  await expect(replay(0)).rejects.toThrow("offline");
  expect(mockBytes.get(`artifact:${temp}`)).toEqual(bytes);
  http.mockResolvedValueOnce({ pathname: "server/invoice.pdf" });
  await replay(0);
  expect(localLibrary().artifacts).toEqual([]);
  expect(mockBytes.size).toBe(0);
});

test("rotating signed media URLs reuse the encrypted copy without persisting the token", async () => {
  const url = "https://example.private.blob.vercel-storage.com/abc.png";
  await seedMediaCache({ url: `${url}?token=old`, bytes });
  onlineManager.setOnline(false);
  expect(await mediaBytes(`${url}?token=new`)).toEqual(bytes);
  expect([...mockBytes.keys()].join("")).not.toContain("token=");
  await expect(mediaBytes("https://other.private.blob.vercel-storage.com/abc.png")).rejects.toThrow("available offline");
});
