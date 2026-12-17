"use client";

import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import {
  appendChatEventAction,
  appendChatEventsAction,
  checkSendLimitAction,
  clearChatPendingMessageAction,
  createChatAction,
  deleteChatAction,
  markChatPendingMessageAction,
  markChatReadAction,
  saveChatSessionStateAction,
  saveChatSnapshotAction,
  skipChatAuthorizationAction,
  upgradeChatTitleAction,
} from "@/app/actions/chat";
import {
  appendLocalChatEvent,
  appendLocalBatch,
  clearLocalChatPendingMessage,
  createLocalChat,
  deleteLocalChat,
  getLocalChat,
  listLocalChats,
  markLocalChatPendingMessage,
  markLocalChatRead,
  saveLocalChatSession,
  saveLocalChatSnapshot,
  setLocalChatWorkMode,
  skipLocalChatAuthorization,
} from "@/lib/chat/local-store";
import type { StorageMode } from "@/lib/chat/types";
import { persistWithRetry } from "@/lib/chat/persistence-retry";
import { reconcileBatch } from "@/lib/chat/transcript";
import { isWorkMode, normalizeWorkMode, type WorkMode } from "@/lib/work-mode";

export type PrepareChatResult =
  | {
      allowed: true;
      chat: { id: string; title: string; projectId: string | null; workMode: WorkMode };
    }
  | { allowed: false; message: string; retryAfter: number };

/** Only retry preparation, never an eve message with unknown delivery status. */
export async function prepareClientChat(input: {
  chatId?: string | null;
  message?: string;
  projectId?: string | null;
  builtinSpecialistKey?: string | null;
  workMode?: WorkMode;
  session?: ClientSessionState;
  requestId: string;
  kind?: "chat" | "job";
}): Promise<PrepareChatResult> {
  // Existing chats may have been changed on another device. Only an explicit
  // PATCH may replace their mode; preparation reads it back for this turn.
  const body = JSON.stringify(input.chatId ? { ...input, workMode: undefined } : input);
  return persistWithRetry(async () => {
    const response = await fetch("/api/chats/prepare", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    const result = (await response.json().catch(() => null)) as
      | PrepareChatResult
      | { error: string }
      | null;
    if (result && typeof result === "object" && "allowed" in result) {
      if (result.allowed === false) return result;
      if (response.ok && result.allowed && result.chat?.id) {
        return {
          ...result,
          chat: { ...result.chat, workMode: normalizeWorkMode(result.chat.workMode) },
        };
      }
    }
    throw Object.assign(
      new Error(result && typeof result === "object" && "error" in result
        ? result.error
        : "Failed to prepare chat."),
      // A truncated success response may have already committed the row.
      { status: response.ok ? 502 : response.status },
    );
  });
}

export function listClientChats(storageMode: StorageMode) {
  return storageMode === "browser" ? listLocalChats() : [];
}

export async function getClientChat(storageMode: StorageMode, chatId: string) {
  if (storageMode === "browser") {
    return getLocalChat(chatId);
  }

  const response = await fetch(`/api/chats/${encodeURIComponent(chatId)}`);

  if (!response.ok) {
    throw new Error(response.status === 404 ? "Chat not found." : "Failed to load chat history.");
  }

  const data = (await response.json()) as {
    readonly chat: ReturnType<typeof getLocalChat>;
  };

  return data.chat;
}

export async function createClientChat(
  storageMode: StorageMode,
  input?: {
    readonly pendingUserMessage?: string;
    readonly projectId?: string | null;
    readonly workMode?: WorkMode;
  },
) {
  return storageMode === "browser"
    ? createLocalChat(input?.pendingUserMessage, input?.workMode)
    : createChatAction(input);
}

export async function setClientChatWorkMode(
  storageMode: StorageMode,
  chatId: string,
  workMode: WorkMode,
): Promise<WorkMode> {
  if (storageMode === "browser") {
    setLocalChatWorkMode(chatId, workMode);
    return workMode;
  }

  const response = await fetch(`/api/chats/${encodeURIComponent(chatId)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ workMode }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !isWorkMode(result?.workMode)) {
    throw new Error("Could not save work mode. Try again.");
  }
  return result.workMode;
}

export async function deleteClientChat(storageMode: StorageMode, chatId: string) {
  if (storageMode === "browser") {
    deleteLocalChat(chatId);
    return;
  }

  await deleteChatAction(chatId);
}

export async function checkClientSendLimit(
  storageMode: StorageMode,
  input?: { readonly message?: string },
) {
  return storageMode === "browser"
    ? ({ allowed: true } as const)
    : checkSendLimitAction(input);
}

export async function markClientChatPendingMessage(
  storageMode: StorageMode,
  input: { readonly chatId: string; readonly message: string },
) {
  return storageMode === "browser"
    ? markLocalChatPendingMessage(input.chatId, input.message)
    : markChatPendingMessageAction(input);
}

export async function clearClientChatPendingMessage(
  storageMode: StorageMode,
  chatId: string,
  expectedMessage?: string,
) {
  if (storageMode === "browser") {
    if (expectedMessage !== undefined &&
        getLocalChat(chatId)?.pendingUserMessage !== expectedMessage.trim()) return;
    clearLocalChatPendingMessage(chatId);
    return;
  }

  await clearChatPendingMessageAction(chatId, expectedMessage);
}

export async function appendClientChatEvent(
  storageMode: StorageMode,
  input: {
    readonly chatId: string;
    readonly event: SessionStreamEvent;
    readonly eventIndex: number;
  },
) {
  if (storageMode === "browser") {
    appendLocalChatEvent(input);
    return;
  }

  await appendChatEventAction(input);
}

export async function appendClientChatEvents(
  storageMode: StorageMode,
  input: {
    readonly chatId: string;
    readonly session?: ClientSessionState;
    readonly expectedNextIndex?: number;
    readonly expectedSessionId?: string | null;
    readonly events: readonly {
      readonly event: SessionStreamEvent;
      readonly eventIndex: number;
    }[];
  },
) {
  if (storageMode === "browser") {
    appendLocalBatch(input);
    return;
  }

  const result = await appendChatEventsAction(input);
  if (result && !result.ok) {
    const fresh = await getClientChat(storageMode, input.chatId);
    const suffix = reconcileBatch(fresh, input.events, input.session);
    if (suffix) {
      if (!suffix.length) return;
      const retry = await appendChatEventsAction({
        ...input, events: suffix, expectedNextIndex: suffix[0]!.eventIndex,
        expectedSessionId: input.session!.sessionId,
      });
      if (retry.ok) return;
    }
    throw new Error("This conversation changed on another device. Your unsaved messages are still here.");
  }
}

export async function saveClientChatSession(
  storageMode: StorageMode,
  input: { readonly chatId: string; readonly session: ClientSessionState },
) {
  if (storageMode === "browser") {
    saveLocalChatSession(input.chatId, input.session);
    return;
  }

  await saveChatSessionStateAction(input);
}

export async function saveClientChatSnapshot(
  storageMode: StorageMode,
  input: {
    readonly chatId: string;
    readonly events: readonly SessionStreamEvent[];
    readonly session: ClientSessionState | undefined;
  },
): Promise<{ readonly ok: true; readonly title?: string }> {
  if (storageMode === "browser") {
    saveLocalChatSnapshot(input);
    return { ok: true };
  }

  return saveChatSnapshotAction(input);
}

export async function upgradeClientChatTitle(
  storageMode: StorageMode,
  input: { readonly chatId: string; readonly firstUserText: string },
): Promise<{ readonly ok: true; readonly title?: string }> {
  if (storageMode === "browser") {
    return { ok: true };
  }
  return upgradeChatTitleAction(input);
}

export async function skipClientChatAuthorization(
  storageMode: StorageMode,
  input: {
    readonly chatId: string;
    readonly events: readonly SessionStreamEvent[];
    readonly session: ClientSessionState | undefined;
  },
) {
  return storageMode === "browser"
    ? skipLocalChatAuthorization(input)
    : skipChatAuthorizationAction(input);
}

export async function markClientChatRead(
  storageMode: StorageMode,
  chatId: string,
) {
  if (storageMode === "browser") {
    markLocalChatRead(chatId);
    return { lastReadAt: new Date().toISOString() };
  }
  return markChatReadAction(chatId);
}
