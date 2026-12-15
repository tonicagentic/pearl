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
  clearLocalChatPendingMessage,
  createLocalChat,
  deleteLocalChat,
  getLocalChat,
  listLocalChats,
  markLocalChatPendingMessage,
  markLocalChatRead,
  saveLocalChatSession,
  saveLocalChatSnapshot,
  skipLocalChatAuthorization,
} from "@/lib/chat/local-store";
import type { StorageMode } from "@/lib/chat/types";
import { persistWithRetry } from "@/lib/chat/persistence-retry";

type PrepareChatResult =
  | {
      allowed: true;
      chat: { id: string; title: string; projectId: string | null };
    }
  | { allowed: false; message: string; retryAfter: number };

/** Only retry preparation, never an eve message with unknown delivery status. */
export async function prepareClientChat(input: {
  chatId?: string | null;
  message?: string;
  projectId?: string | null;
  builtinSpecialistKey?: string | null;
  session?: ClientSessionState;
  requestId: string;
  kind?: "chat" | "job";
}): Promise<PrepareChatResult> {
  const body = JSON.stringify(input);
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
      if (result.allowed === false || (response.ok && result.allowed && result.chat?.id)) {
        return result;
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
  },
) {
  return storageMode === "browser"
    ? createLocalChat(input?.pendingUserMessage)
    : createChatAction(input);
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
    readonly events: readonly {
      readonly event: SessionStreamEvent;
      readonly eventIndex: number;
    }[];
  },
) {
  if (storageMode === "browser") {
    for (const entry of input.events) {
      appendLocalChatEvent({
        chatId: input.chatId,
        event: entry.event,
        eventIndex: entry.eventIndex,
      });
    }
    return;
  }

  await appendChatEventsAction(input);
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
