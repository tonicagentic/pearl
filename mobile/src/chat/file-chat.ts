import { SessionStore } from "eve/client";

import { EPHEMERAL_MARKER, FILE_TURN_MARKER, MODE_MARKER } from "../../../lib/agent-mode-context";
import {
  clearLiveReplyText,
  discardLiveReplyLine,
  flushLiveReplyPublish,
  getLiveReplyText,
  pushLiveReplyDelta,
  subscribeLiveReplyText,
  trackLiveReplyLine,
} from "../../../lib/chat/live-reply-text";
import { checkSendLimit } from "../chats-client";
import { AGENT_URL, getAuthCookie } from "../eve-transport";
import { authedJson } from "../http";
import { lastAssistantPlainText } from "../live-chat-tools";
import { hasPendingAction, hasPendingCore } from "../offline/actions";
import { currentStore, getLocal, subscribeLocal } from "../offline/store";
import { isTempId } from "../offline-mutation-queue";
import { buildTurnClientContext } from "../turn-client-context";
import { isBillingDenial, paidActionMessage, type PaidActionGate } from "./paid-action";
import { mobileSessionStoreOptions } from "./session-store-options";

export type FileTarget = { kind: "note" | "artifact"; fileId: string };
export type FileChange = { content: string; version: string; updatedAt: string };
export type FileTurn = {
  id: string;
  message: string;
  reply: string;
  canUndo: boolean;
  undone: boolean;
};
type FileResult = { turns: FileTurn[]; change?: FileChange };
type Request = { action: "undo"; turnId: string } | {
  action: "send";
  message: string;
  selection: string;
  onReply: (reply: string) => void;
};
type Editor = FileTarget & {
  flush: () => Promise<boolean>;
  getContent: () => string;
  onChange: (change: FileChange) => void;
};

export function resolveFileId(id: string) {
  return isTempId(id) ? getLocal<string>(`alias:${id}`) ?? id : id;
}

function post<T>({ kind, fileId }: FileTarget, body: object, signal: AbortSignal) {
  return authedJson<T>("/api/file-chat", {
    method: "POST", json: { kind, fileId, ...body }, signal,
  });
}

export async function fileHistory(file: FileTarget, signal: AbortSignal) {
  const fileId = resolveFileId(file.fileId);
  if (isTempId(fileId)) return [];
  const { turns } = await post<FileResult>({ ...file, fileId }, { action: "history" }, signal);
  return turns;
}

function pending({ kind, fileId }: FileTarget) {
  const id = resolveFileId(fileId);
  const queued = (key: string) => kind === "artifact"
    ? hasPendingAction(`artifact:${key}`)
    : hasPendingCore("note", key);
  return isTempId(id) || queued(id) || (id !== fileId && queued(fileId));
}

// An autosave can already have started the outbox worker. In that case
// flushNow returns immediately; wait for this file's receipt, not other files.
async function waitForReceipt(file: FileTarget, signal: AbortSignal) {
  if (!pending(file) || signal.aborted) return;
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      unsubscribe();
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, 4000);
    const unsubscribe = subscribeLocal(() => {
      if (!pending(file)) done();
    });
    signal.addEventListener("abort", done);
  });
}

export async function runFileChat(
  editor: () => Editor,
  flushNow: () => Promise<void>,
  gate: PaidActionGate,
  request: Request,
  signal: AbortSignal,
): Promise<FileTurn[]> {
  const { kind, fileId } = editor();
  const file = { kind, fileId };
  const account = currentStore();
  const credential = getAuthCookie();
  const assertCurrent = () => {
    if (signal.aborted || account !== currentStore() || credential !== getAuthCookie() ||
        editor().kind !== kind || resolveFileId(editor().fileId) !== resolveFileId(fileId)) {
      throw new Error("The open file or account changed.");
    }
  };
  const checkAccess = () => {
    assertCurrent();
    const block = gate.getBlock();
    if (block && (block === "offline" || request.action === "send")) {
      throw new Error(paidActionMessage[block]);
    }
  };
  checkAccess();
  if (!await editor().flush()) throw new Error("Wait for your changes to save, then try again.");
  checkAccess();
  await flushNow();
  checkAccess();
  await waitForReceipt(file, signal);
  checkAccess();
  if (pending(file)) throw new Error("Sync this file’s pending changes before trying again.");

  const target = { kind, fileId: resolveFileId(fileId) };
  const content = editor().getContent();
  const unchanged = () => {
    assertCurrent();
    if (resolveFileId(fileId) !== target.fileId || pending(file) || editor().getContent() !== content) {
      throw new Error("The file changed. Review it before trying again.");
    }
  };
  const apply = ({ turns, change }: FileResult) => {
    unchanged();
    if (change) editor().onChange(change);
    return turns;
  };
  if (request.action === "undo") {
    return apply(await post<FileResult>(target, { ...request, content }, signal));
  }

  const { message, selection, onReply } = request;
  // No Home binding, session hydration or chat row. The server supplies the
  // file's history to a fresh writer and commits changes only at finish.
  const store = new SessionStore(mobileSessionStoreOptions({
    baseUrl: AGENT_URL,
    headers: () => {
      const token = getAuthCookie();
      return token && token === credential
        ? { authorization: `Bearer ${token}` }
        : ({} as Record<string, string>);
    },
  }));
  store.setCallbacks({
    onEvent(event) {
      trackLiveReplyLine(store, event.meta.endOfLine);
      if (event.type === "content.delta") {
        pushLiveReplyDelta(store, { ...event.data, turnId: event.scope?.turnId });
      } else {
        flushLiveReplyPublish(store);
      }
    },
    onError: () => discardLiveReplyLine(store),
  });
  const unsubscribe = subscribeLiveReplyText(store, () => {
    if (!signal.aborted) onReply(getLiveReplyText(store));
  });
  const release = store.observe();
  try {
    const limit = await checkSendLimit({ message });
    if (!limit.allowed) throw new Error(`${limit.message} Retry in ${limit.retryAfter}s.`);
    checkAccess();
    await store.prewarm();
    checkAccess();
    unchanged();
    const sessionId = store.snapshot.session?.sessionId;
    if (!sessionId) throw store.snapshot.error ?? new Error("Couldn’t start file chat.");
    const { turnId } = await post<{ turnId: string }>(target, {
      action: "begin", sessionId, content, message, selection,
    }, signal);
    if (!turnId) throw new Error("Couldn’t start file chat.");
    checkAccess();
    unchanged();
    const context = buildTurnClientContext(null, null, null, null, null);
    delete context[EPHEMERAL_MARKER];
    const delivery = await store.send({
      message, signal,
      clientContext: { ...context, [MODE_MARKER]: "agent", [FILE_TURN_MARKER]: turnId },
    });
    if (!delivery?.deliveryId) throw store.snapshot.error ?? new Error("Couldn’t send your message.");
    const result = await delivery.result({ signal });
    if (result.status === "failed") throw new Error(result.error.message);
    if (result.status === "awaiting-input") {
      throw new Error("Pearl needs more input. Try a specific edit to this file. No changes were made.");
    }
    if (result.status === "cancelled") throw new Error("Request cancelled. Your draft is saved.");
    // A settled delivery can publish text to the transcript without a reply
    // field. Never mistake an imported response from a prior turn for this one.
    const messages = store.snapshot.messages ?? [];
    const userIndex = messages.findLastIndex((row) => row.role === "user");
    const reply = result.reply?.trim() || (userIndex < 0 ? "" : lastAssistantPlainText(messages.slice(userIndex + 1)));
    if (!reply) throw new Error("Pearl returned no answer. Your draft is saved. Try again.");
    unchanged();
    unsubscribe();
    onReply(reply);
    return apply(await post<FileResult>(target, { action: "finish", turnId, reply, content }, signal));
  } catch (error) {
    if (isBillingDenial(error) && account === currentStore()) void gate.refresh("denied");
    throw error;
  } finally {
    unsubscribe();
    release();
    clearLiveReplyText(store);
    if (store.snapshot.session && credential === getAuthCookie()) void store.end().catch(() => {});
  }
}
