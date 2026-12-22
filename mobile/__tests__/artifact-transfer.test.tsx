import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Share } from "react-native";
import { LibraryUpload } from "@/components/library/library-upload";
import { releasePickedFile, uploadPickedFile } from "@/src/artifact-transfer";
import { previewArtifact } from "@/src/artifacts-client";
import { authedFetch, authedJson } from "@/src/http";

const mockPick = jest.fn();
const mockUpload = jest.fn();
const mockPreview = jest.fn();
const mockCanPreview = jest.fn();
const mockDelete = jest.fn();
const mockBytes = jest.fn();
let mockStore: object | undefined;
let mockSize = 0;
jest.mock("@/components/ui/icon", () => ({ Icon: () => null }));
jest.mock("@/components/ui/icons", () => ({}));
jest.mock("@/src/offline-mutation-queue", () => ({ useOfflineSyncStatus: () => ({ failures: [] }) }));
jest.mock("@/src/offline/store", () => ({
  currentStore: () => mockStore, hasStore: () => !!mockStore,
  getLocal: () => undefined, subscribeLocal: () => () => {},
}));
jest.mock("@/src/eve-transport", () => ({ AGENT_URL: "https://example.test", getAuthCookie: () => "app-only" }));
jest.mock("@/src/session-store", () => ({}));
jest.mock("@/src/http", () => ({
  ...jest.requireActual("@/src/http"), authedFetch: jest.fn(), authedJson: jest.fn(),
}));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: (...args: unknown[]) => mockPick(...args) }));
jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("node:crypto").randomUUID() }));
jest.mock("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///cache" } },
  File: class {
    uri: string;
    constructor(path: string, name?: string) { this.uri = name ? `file:///cache/${name}` : path; }
    exists = true;
    size = mockSize;
    bytes = mockBytes;
    upload = mockUpload;
    delete = () => mockDelete(this.uri);
    canPreview = mockCanPreview;
    preview = mockPreview;
    create() {}
    writeSync() {}
  },
}));

const asset = { name: "slides.pptx", uri: "file:///cache/DocumentPicker/presentation.pptx" };
const ticket = {
  attempt: "try", putUrl: "https://blob.test/put", cancelUrl: "https://blob.test/cancel",
  headers: { "content-type": "application/test" },
};
const api = jest.mocked(authedJson);
const client = new QueryClient();
const originalFetch = global.fetch;
beforeEach(() => {
  jest.resetAllMocks();
  mockStore = undefined;
  mockSize = 25 * 1024 * 1024;
  onlineManager.setOnline(true);
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
  api.mockImplementation(async (_, args) =>
    (args?.json as { action: string }).action === "prepare" ? ticket : { pathname: "saved/slides.pptx" });
});
afterEach(() => {
  global.fetch = originalFetch;
  onlineManager.setOnline(true);
  jest.restoreAllMocks();
});

test("large uploads use native disk-backed PUT, report real progress and confirm with the same ID", async () => {
  const progress = jest.fn();
  const { signal } = new AbortController();
  mockUpload.mockImplementation(async (_, options) => {
    options.onProgress({ bytesSent: mockSize / 2 });
    return { status: 200 };
  });
  await expect(uploadPickedFile(asset, "stable", client, signal, progress)).resolves.toBe("saved/slides.pptx");
  expect(mockBytes).not.toHaveBeenCalled();
  expect(mockUpload).toHaveBeenCalledWith(ticket.putUrl, expect.objectContaining({
    httpMethod: "PUT", signal, headers: ticket.headers,
  }));
  expect(progress.mock.calls).toEqual([[47], [95]]);
  expect(api.mock.calls.map(([, args]) => args?.json)).toEqual([
    { action: "prepare", id: "stable", name: asset.name, size: mockSize },
    { action: "complete", id: "stable", name: asset.name, size: mockSize, attempt: "try" },
  ]);
});

test.each(["cancel", "switch"])("%s never publishes a late PUT and removes only its private staging object", async (reason) => {
  const abort = new AbortController();
  mockUpload.mockImplementation(async () => {
    if (reason === "cancel") abort.abort();
    else mockStore = {};
    return { status: 200 };
  });
  await expect(uploadPickedFile(asset, "stable", client, abort.signal, jest.fn())).rejects.toThrow("cancelled");
  expect(api).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(ticket.cancelUrl, expect.objectContaining({ method: "DELETE", credentials: "omit" }));
  releasePickedFile({ ...asset, uri: "file:///documents/original.pptx" });
  expect(mockDelete).not.toHaveBeenCalled();
  releasePickedFile(asset);
  expect(mockDelete).toHaveBeenCalledWith(asset.uri);
});

test("offline and oversized files fail before reading bytes or requesting tickets", async () => {
  const run = () => uploadPickedFile(asset, "id", client, new AbortController().signal, jest.fn());
  onlineManager.setOnline(false);
  await expect(run()).rejects.toThrow("Connect");
  mockSize++;
  await expect(run()).rejects.toThrow("25 MB");
  expect(mockBytes).not.toHaveBeenCalled();
  expect(api).not.toHaveBeenCalled();
});

test("multi-select isolates failures, retries with the same upload ID and retries placement separately", async () => {
  const placed = jest.fn().mockRejectedValueOnce(new Error("folder")).mockResolvedValue(undefined);
  mockPick.mockResolvedValue({ assets: [asset, { name: "bad.exe", uri: "file:///documents/bad.exe" }] });
  mockUpload.mockResolvedValueOnce({ status: 503 }).mockResolvedValue({ status: 201 });
  await render(<QueryClientProvider client={client}><LibraryUpload onUploaded={placed} /></QueryClientProvider>);
  await fireEvent.press(screen.getByLabelText("Upload"));
  expect(mockPick).toHaveBeenCalledWith(expect.objectContaining({ multiple: true, copyToCacheDirectory: true }));
  await screen.findByText(/Choose a PDF/);
  await fireEvent.press(screen.getByLabelText("Retry slides.pptx"));
  await screen.findByText(/couldn’t move/);
  await fireEvent.press(screen.getByLabelText("Retry slides.pptx"));
  await waitFor(() => expect(placed).toHaveBeenCalledTimes(2));
  expect(placed).toHaveBeenCalledWith("saved/slides.pptx");
  expect(mockUpload).toHaveBeenCalledTimes(2);
  expect(api.mock.calls[0][1]?.json).toEqual(api.mock.calls[1][1]?.json);
  expect(mockDelete).toHaveBeenCalledWith(asset.uri);
});

test("native Office preview keeps the file alive; failed PDF preview shares the cached file instead", async () => {
  const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "dismissedAction" });
  jest.mocked(authedFetch).mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(32) } as Response);
  mockCanPreview.mockResolvedValue(true);
  mockPreview.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("No handler"));
  const item = { kind: "file" as const, size: 32, uploadedAt: "1", basename: "a.docx", pathname: "path/a.docx" };
  await previewArtifact(item);
  expect(mockPreview).toHaveBeenCalledWith({ title: "a.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  expect(mockDelete).not.toHaveBeenCalled();
  expect(share).not.toHaveBeenCalled();
  await previewArtifact({ ...item, basename: "b.pdf", pathname: "path/b.pdf" });
  expect(share).toHaveBeenCalledWith({ title: "b.pdf", url: expect.stringMatching(/b\.pdf$/) });
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(authedFetch).toHaveBeenCalledTimes(2);
});
