"use client";

const PINNED_CHATS_KEY = "pearl.pinned_chats.v1";
const MAX_PINNED_CHATS = 12;
const EMPTY_PINNED: readonly string[] = [];

type Listener = () => void;

let cachedIds: readonly string[] | null = null;
const listeners = new Set<Listener>();

function readPinnedChatIds(): readonly string[] {
  if (cachedIds) return cachedIds;
  if (typeof window === "undefined") return EMPTY_PINNED;
  try {
    const raw = window.localStorage.getItem(PINNED_CHATS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    cachedIds = Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string" && value.length > 0).slice(0, MAX_PINNED_CHATS)
      : EMPTY_PINNED;
  } catch {
    cachedIds = EMPTY_PINNED;
  }
  return cachedIds;
}

function emit(next: readonly string[]) {
  cachedIds = next;
  try {
    window.localStorage.setItem(PINNED_CHATS_KEY, JSON.stringify(next));
  } catch {
    // In-memory pins still update for this tab.
  }
  for (const listener of listeners) listener();
}

export function getPinnedChatIds(): readonly string[] {
  return readPinnedChatIds();
}

export function getServerPinnedChatIds(): readonly string[] {
  return EMPTY_PINNED;
}

export function subscribePinnedChats(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isPinnedChat(chatId: string): boolean {
  return readPinnedChatIds().includes(chatId);
}

/** Returns true when the chat is pinned after the toggle. */
export function togglePinnedChat(chatId: string): boolean {
  const current = readPinnedChatIds();
  const exists = current.includes(chatId);
  const next = exists
    ? current.filter((id) => id !== chatId)
    : [chatId, ...current].slice(0, MAX_PINNED_CHATS);
  emit(next);
  return !exists;
}
