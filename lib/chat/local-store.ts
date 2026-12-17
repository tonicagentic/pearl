"use client";

import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import { chatPresence } from "@/lib/chat/events";
import { projectChatWindow } from "@/lib/chat/hydration-window";
import type { IndexedEvent } from "@/lib/chat/transcript";
import { createFallbackTitle, DEFAULT_CHAT_TITLE } from "@/lib/chat/title";
import type { ActiveChat, ChatListItem } from "@/lib/chat/types";
import { normalizeWorkMode, type WorkMode } from "@/lib/work-mode";

const STORAGE_KEY = "eve-chat-template:chats";
const STORAGE_VERSION = 2;
const MAX_STORED_CHATS = 50;

type StoredChat = ActiveChat & {
  readonly updatedAt: string;
  readonly lastReadAt: string;
};

type StoredChatState = {
  readonly chats: readonly StoredChat[];
  readonly version: typeof STORAGE_VERSION;
};

export function listLocalChats(): ChatListItem[] {
  return readState().chats.map(toListItem);
}

export function getLocalChat(chatId: string): ActiveChat | null {
  const chat = readState().chats.find((item) => item.id === chatId);

  return chat ? toActiveChat(chat) : null;
}

export function createLocalChat(pendingUserMessage?: string, workMode: WorkMode = "auto") {
  const pendingMessage = pendingUserMessage?.trim() || null;
  const now = new Date().toISOString();
  const chat: StoredChat = {
    events: [],
    id: crypto.randomUUID(),
    pendingUserMessage: pendingMessage,
    projectId: null,
    remoteAgentId: null,
    customAgent: null,
    builtinSpecialistKey: null,
    workMode,
    session: undefined,
    spokenTurns: [],
    quickTurns: [],
    title: pendingMessage ? createFallbackTitle(pendingMessage) : DEFAULT_CHAT_TITLE,
    nextEventIndex: 0,
    hydratedFromIndex: 0,
    updatedAt: now,
    lastReadAt: now,
  };

  updateState((chats) => [chat, ...chats]);

  return toListItem(chat);
}

export function setLocalChatWorkMode(chatId: string, workMode: WorkMode) {
  updateChat(chatId, (chat) => ({ ...chat, workMode }));
}

export function markLocalChatRead(chatId: string, readAt = new Date()) {
  const iso = readAt.toISOString();
  return updateChat(chatId, (chat) => ({
    ...chat,
    lastReadAt: iso,
  }));
}

export function deleteLocalChat(chatId: string) {
  const existing = readState().chats.find((chat) => chat.id === chatId);
  const sessionId = existing?.session?.sessionId;
  if (sessionId && typeof fetch === "function") {
    // Best-effort same-origin end; never blocks local delete.
    void fetch(`/eve/v1/session/${encodeURIComponent(sessionId)}/end`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "chat_deleted" }),
    }).catch(() => {});
  }
  updateState((chats) => chats.filter((chat) => chat.id !== chatId));
}

export function markLocalChatPendingMessage(chatId: string, message: string) {
  const pendingMessage = message.trim();

  if (!pendingMessage) {
    throw new Error("Message cannot be empty.");
  }

  return updateChat(chatId, (chat) => ({
    ...chat,
    pendingUserMessage: pendingMessage,
    title:
      chat.title === DEFAULT_CHAT_TITLE
        ? createFallbackTitle(pendingMessage)
        : chat.title,
    updatedAt: new Date().toISOString(),
  }));
}

export function clearLocalChatPendingMessage(chatId: string) {
  updateChat(chatId, (chat) => ({
    ...chat,
    pendingUserMessage: null,
  }));
}

export function appendLocalChatEvent({
  chatId,
  event,
  eventIndex,
}: {
  readonly chatId: string;
  readonly event: SessionStreamEvent;
  readonly eventIndex: number;
}) {
  updateChat(chatId, (chat) => {
    const events = [...chat.events];

    if (eventIndex >= events.length) {
      events.push(event);
    } else {
      events[eventIndex] = event;
    }

    return {
      ...chat,
      events,
      nextEventIndex: Math.max(chat.nextEventIndex ?? events.length, eventIndex + 1),
    };
  });
}

export function appendLocalBatch(input: {
  chatId: string; events: readonly IndexedEvent[]; session?: ClientSessionState;
  expectedNextIndex?: number; expectedSessionId?: string | null;
}) {
  updateChat(input.chatId, chat => {
    const next = chat.events.length;
    if ((input.expectedNextIndex !== undefined && input.expectedNextIndex !== next) ||
        (input.expectedSessionId !== undefined && input.expectedSessionId !== (chat.session?.sessionId ?? null)) ||
        input.events.some((row, i) => row.eventIndex !== next + i)) {
      throw new Error("This conversation changed in another tab. Reopen it before saving.");
    }
    const events = [...chat.events, ...input.events.map(row => row.event)];
    const session = !input.session ? chat.session :
      chat.session?.sessionId === input.session.sessionId
        ? { ...chat.session, ...input.session }
        : { ...input.session, _archiveStart: next };
    return { ...chat, events, session, nextEventIndex: events.length };
  });
}

export function saveLocalChatSession(chatId: string, session: ClientSessionState) {
  updateChat(chatId, (chat) => ({ ...chat, session }));
}

export function saveLocalChatSnapshot({
  chatId,
  events,
  session,
}: {
  readonly chatId: string;
  readonly events: readonly SessionStreamEvent[];
  readonly session: ClientSessionState | undefined;
}) {
  updateChat(chatId, (chat) => {
    const streamChanged = events.length !== chat.events.length;
    return {
      ...chat,
      events,
      pendingUserMessage: null,
      session,
      nextEventIndex: events.length,
      hydratedFromIndex: 0,
      // Keep Recents ordered by last message, not by idle open/resume saves.
      ...(streamChanged ? { updatedAt: new Date().toISOString() } : {}),
    };
  });
}

export function skipLocalChatAuthorization({
  chatId,
  events,
  session,
}: {
  readonly chatId: string;
  readonly events: readonly SessionStreamEvent[];
  readonly session: ClientSessionState | undefined;
}) {
  const chat = updateChat(chatId, (current) => ({
    ...current,
    events: [...current.events, ...events],
    pendingUserMessage: null,
    session,
    updatedAt: new Date().toISOString(),
  }));

  return {
    chat: toListItem(chat),
    eventCount: events.length,
    eventIndex: chat.events.length - events.length,
  };
}

function updateChat(chatId: string, update: (chat: StoredChat) => StoredChat) {
  const currentChat = readState().chats.find((chat) => chat.id === chatId);

  if (!currentChat) {
    throw new Error("Chat not found.");
  }

  const updatedChat = update(currentChat);

  updateState((chats) =>
    chats.map((chat) => (chat.id === chatId ? updatedChat : chat)),
  );

  return updatedChat;
}

function updateState(update: (chats: readonly StoredChat[]) => readonly StoredChat[]) {
  const nextChats = [...update(readState().chats)]
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, MAX_STORED_CHATS);

  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ chats: nextChats, version: STORAGE_VERSION } satisfies StoredChatState),
    );
  } catch {
    throw new Error("Browser storage is full. Delete an older chat and try again.");
  }
}

function readState(): StoredChatState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return emptyState();
    }

    const parsed = JSON.parse(raw) as Partial<StoredChatState>;

    if (parsed.version !== STORAGE_VERSION || !Array.isArray(parsed.chats)) {
      return emptyState();
    }

    const chats = parsed.chats.filter(isStoredChat);

    return { chats, version: STORAGE_VERSION };
  } catch {
    return emptyState();
  }
}

function isStoredChat(value: unknown): value is StoredChat {
  if (!value || typeof value !== "object") {
    return false;
  }

  const chat = value as Partial<StoredChat>;

  return (
    typeof chat.id === "string" &&
    typeof chat.title === "string" &&
    typeof chat.updatedAt === "string" &&
    Array.isArray(chat.events)
  );
}

function toActiveChat(chat: StoredChat): ActiveChat {
  const events = chat.events;
  const window = projectChatWindow(events.map((event, eventIndex) => ({ event, eventIndex })), chat.session);
  return {
    ...window,
    id: chat.id,
    pendingUserMessage: chat.pendingUserMessage ?? null,
    projectId: chat.projectId ?? null,
    remoteAgentId: null,
    customAgent: null,
    builtinSpecialistKey: null,
    workMode: normalizeWorkMode(chat.workMode),
    session: chat.session && { ...chat.session, streamIndex: window.streamIndex },
    spokenTurns: chat.spokenTurns ?? [],
    quickTurns: chat.quickTurns ?? [],
    title: chat.title,
    nextEventIndex: chat.nextEventIndex ?? events.length,
    hydratedFromIndex: chat.hydratedFromIndex ?? 0,
  };
}

function toListItem(chat: StoredChat): ChatListItem {
  const presence = chatPresence(chat.events, {
    lastReadAt: chat.lastReadAt,
  });
  return {
    id: chat.id,
    title: chat.title,
    updatedAt: chat.updatedAt,
    waitingForInput: presence === "waiting",
    presence,
  };
}

function emptyState(): StoredChatState {
  return { chats: [], version: STORAGE_VERSION };
}
