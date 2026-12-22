import { SessionStore } from "eve/client";
import { fileHistory, runFileChat } from "../src/chat/file-chat";
import { openFileDraft } from "../src/chat/file-draft";
import { checkSendLimit } from "../src/chats-client";
import { authedJson } from "../src/http";
import { hasPendingAction, hasPendingCore } from "../src/offline/actions";
import { buildTurnClientContext } from "../src/turn-client-context";

jest.mock("eve/client", () => ({ SessionStore: jest.fn() }));
jest.mock("../src/chats-client", () => ({ checkSendLimit: jest.fn() }));
jest.mock("../src/http", () => ({ authedJson: jest.fn() }));
jest.mock("../src/eve-transport", () => ({ AGENT_URL: "https://example.test", getAuthCookie: () => "token" }));
jest.mock("../src/offline/actions", () => ({ hasPendingAction: jest.fn(), hasPendingCore: jest.fn() }));
jest.mock("../src/offline-mutation-queue", () => ({ isTempId: (id: string) => id.startsWith("temp:") }));
jest.mock("../src/turn-client-context", () => ({
  buildTurnClientContext: jest.fn(() => ({ eveEphemeral: "true", eveAgentMode: "plan", model: "chosen" })),
}));
jest.mock("../src/offline/store", () => ({
  currentStore: () => mockDb,
  getLocal: (key: string) => mockDb.get(key),
  putLocal: (key: string, value: string) => mockDb.set(key, value),
  removeLocal: (key: string) => mockDb.delete(key),
  listLocal: (prefix: string) => Array.from(mockDb.entries())
    .filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, value })),
  transaction: (fn: () => void) => fn(),
  subscribeLocal: () => () => {},
}));

let mockDb = new Map<string, string>();
const post = jest.mocked(authedJson);
const change = { content: "new", version: "2", updatedAt: "today" };

beforeEach(() => {
  jest.clearAllMocks();
  mockDb = new Map();
  jest.mocked(checkSendLimit).mockResolvedValue({ allowed: true });
});

function harness() {
  const gate = { block: null, getBlock: jest.fn((): "billing" | null => null), refresh: jest.fn() };
  const editor = {
    kind: "note" as const, fileId: "id", flush: jest.fn(async () => true),
    getContent: jest.fn(() => "before"), onChange: jest.fn(),
  };
  const flush = jest.fn(async () => {});
  const signal = new AbortController().signal;
  const onReply = jest.fn();
  const release = jest.fn();
  const end = jest.fn(async () => {});
  const result = jest.fn(async () => ({ status: "completed", reply: "done" }));
  let emit: (event: object) => void;
  const send = jest.fn(async () => {
    for (const data of [
      { partId: "private", kind: "reasoning", delta: "secret" },
      { partId: "private", delta: "more" },
      { partId: "text", delta: "Hi" },
      { partId: "text", delta: "!" },
    ]) emit({ type: "content.delta", meta: {}, data });
    emit({ type: "content.completed", meta: {} });
    return { deliveryId: "delivery", result };
  });
  const prewarm = jest.fn();
  const snapshot = {
    session: { sessionId: "fresh" },
    messages: [] as { role: string; parts: { type: string; text: string }[] }[],
  };
  jest.mocked(SessionStore).mockImplementation(() => ({
    snapshot, prewarm, send, end,
    observe: () => release,
    setCallbacks: ({ onEvent }: { onEvent: typeof emit }) => { emit = onEvent; },
  }) as unknown as SessionStore);
  const run = () => runFileChat(() => editor, flush, gate, {
    action: "send", message: "revise", selection: "before", onReply,
  }, signal);
  return { editor, gate, signal, run, release, end, send, result, onReply, flush, prewarm, snapshot };
}

test("syncs and binds a fresh session, streams only text and applies the confirmed edit", async () => {
  const h = harness();
  h.editor.fileId = "temp:1";
  h.flush.mockImplementation(async () => { mockDb.set("alias:temp:1", "id"); });
  post.mockResolvedValueOnce({ turnId: "turn" }).mockResolvedValueOnce({ turns: [], change });
  await h.run();
  expect(h.editor.flush.mock.invocationCallOrder[0]).toBeLessThan(h.flush.mock.invocationCallOrder[0]);
  expect(h.prewarm.mock.invocationCallOrder[0]).toBeLessThan(post.mock.invocationCallOrder[0]);
  expect(hasPendingCore).toHaveBeenCalledWith("note", "id");
  expect(buildTurnClientContext).toHaveBeenCalledWith(null, null, null, null, null);
  expect(h.send).toHaveBeenCalledWith({
    message: "revise", signal: h.signal,
    clientContext: { model: "chosen", eveAgentMode: "agent", pearlFileTurn: "turn" },
  });
  expect(h.onReply.mock.calls).toEqual([["Hi!"], ["done"]]);
  expect(post.mock.calls.map(([, options]) => options?.json)).toEqual([
    { kind: "note", fileId: "id", action: "begin", content: "before", message: "revise",
      selection: "before", sessionId: "fresh" },
    { kind: "note", fileId: "id", action: "finish", content: "before", turnId: "turn", reply: "done" },
  ]);
  expect(h.editor.onChange).toHaveBeenCalledWith(change);
  expect(h.release).toHaveBeenCalled();
  expect(h.end).toHaveBeenCalled();
});

test.each(["completed", "awaiting-input"])("never commits an imported reply for a %s turn without new text", async (status) => {
  const h = harness();
  h.snapshot.messages.push(
    { role: "assistant", parts: [{ type: "text", text: "Old reply" }] },
    { role: "user", parts: [{ type: "text", text: "revise" }] },
  );
  h.result.mockResolvedValueOnce({ status, reply: "" });
  post.mockResolvedValueOnce({ turnId: "turn" });
  await expect(h.run()).rejects.toThrow();
  expect(post).toHaveBeenCalledTimes(1);
  expect(h.editor.onChange).not.toHaveBeenCalled();
});

test("uses a new settled assistant message if the receipt omits the reply", async () => {
  const h = harness();
  h.snapshot.messages.push(
    { role: "user", parts: [{ type: "text", text: "revise" }] },
    { role: "assistant", parts: [{ type: "text", text: "Latest reply" }] },
  );
  h.result.mockResolvedValueOnce({ status: "completed", reply: "" });
  post.mockResolvedValueOnce({ turnId: "turn" }).mockResolvedValueOnce({ turns: [], change });
  await h.run();
  expect(post.mock.calls[1][1]?.json).toMatchObject({ action: "finish", reply: "Latest reply" });
});

test.each(["file", "account", "cancelled"])("does not finish after a %s change", async (what) => {
  const h = harness();
  post.mockResolvedValueOnce({ turnId: "turn" });
  h.result.mockImplementation(async () => {
    if (what === "file") h.editor.getContent.mockReturnValue("different");
    if (what === "account") mockDb = new Map();
    return { status: what === "cancelled" ? "cancelled" : "completed", reply: "done" };
  });
  await expect(h.run()).rejects.toThrow();
  expect(post).toHaveBeenCalledTimes(1);
  expect(h.editor.onChange).not.toHaveBeenCalled();
  expect(h.release).toHaveBeenCalled();
  expect(h.end).toHaveBeenCalled();
});

test("failed saves and denied sends never submit a file turn", async () => {
  const h = harness();
  h.editor.flush.mockResolvedValueOnce(false);
  await expect(h.run()).rejects.toThrow(/save/);
  expect(checkSendLimit).not.toHaveBeenCalled();
  jest.mocked(checkSendLimit).mockResolvedValueOnce({ allowed: false, message: "Limit", retryAfter: 10 });
  await expect(h.run()).rejects.toThrow(/Limit/);
  expect(h.prewarm).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

test("does not undo over pending artifact writes even if flushNow returns", async () => {
  jest.useFakeTimers();
  const h = harness();
  jest.mocked(hasPendingAction).mockReturnValue(true);
  try {
    const undo = runFileChat(() => ({ ...h.editor, kind: "artifact" }), h.flush, h.gate,
      { action: "undo", turnId: "t" }, h.signal);
    const rejected = expect(undo).rejects.toThrow(/pending/);
    await jest.advanceTimersByTimeAsync(5000);
    await rejected;
    expect(post).not.toHaveBeenCalled();
  } finally {
    jest.mocked(hasPendingAction).mockReset();
    jest.useRealTimers();
  }
});

test("rechecks access after prewarm and releases the idle session on denial", async () => {
  const h = harness();
  h.prewarm.mockImplementation(() => { h.gate.getBlock.mockReturnValue("billing"); });
  await expect(h.run()).rejects.toThrow(/plan/);
  expect(post).not.toHaveBeenCalled();
  expect(h.release).toHaveBeenCalled();
  expect(h.end).toHaveBeenCalled();
});

test("an editor change during finish prevents a stale local overwrite", async () => {
  const h = harness();
  post.mockResolvedValueOnce({ turnId: "turn" }).mockImplementationOnce(async () => {
    h.editor.getContent.mockReturnValue("later");
    return { turns: [], change };
  });
  await expect(h.run()).rejects.toThrow(/changed/);
  expect(h.editor.onChange).not.toHaveBeenCalled();
});

test("artifact history and undo use scoped requests without starting a session", async () => {
  const h = harness();
  const file = { kind: "artifact" as const, fileId: "article.md" };
  post.mockResolvedValueOnce({ turns: [] }).mockResolvedValueOnce({ turns: [], change });
  await fileHistory(file, h.signal);
  await runFileChat(() => ({ ...h.editor, ...file }), h.flush, h.gate,
    { action: "undo", turnId: "t" }, h.signal);
  expect(hasPendingAction).toHaveBeenCalledWith("artifact:article.md");
  expect(post.mock.calls.map(([, options]) => options?.json)).toEqual([
    { ...file, action: "history" },
    { ...file, action: "undo", turnId: "t", content: "before" },
  ]);
  expect(h.editor.onChange).toHaveBeenCalledWith(change);
  expect(SessionStore).not.toHaveBeenCalled();
});

test("preserves offline drafts across id promotion without leaking across accounts", () => {
  const temp = { kind: "note" as const, fileId: "temp:1" };
  const file = { ...temp, fileId: "id" };
  const draft = openFileDraft(temp, "one");
  draft.write("keep me");
  mockDb.set("alias:temp:1", "id");
  expect(openFileDraft(file, "one").text).toBe("keep me");
  const original = mockDb;
  mockDb = new Map();
  draft.write("late");
  expect(openFileDraft(file, "two").text).toBe("");
  mockDb = original;
  openFileDraft(file, "one").write("");
  expect(openFileDraft(temp, "one").text).toBe("");
});
