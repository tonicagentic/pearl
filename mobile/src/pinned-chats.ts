import { useCallback, useEffect, useState } from "react";
import * as SecureStore from "expo-secure-store";

const PINNED_CHATS_KEY = "pearl.pinned_chats.v1";
const MAX_PINNED_CHATS = 12;

type Listener = (ids: readonly string[]) => void;

let cachedIds: readonly string[] | null = null;
let demoScopeActive = false;
const listeners = new Set<Listener>();

function emit(next: readonly string[]) {
  cachedIds = next;
  for (const listener of listeners) {
    listener(next);
  }
}

async function loadPinnedChatIds(): Promise<readonly string[]> {
  if (cachedIds !== null) return cachedIds;
  try {
    const raw = await SecureStore.getItemAsync(PINNED_CHATS_KEY);
    if (!raw) {
      cachedIds = [];
      return cachedIds;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      cachedIds = parsed
        .filter((v): v is string => typeof v === "string" && v.length > 0)
        .slice(0, MAX_PINNED_CHATS);
      return cachedIds;
    }
  } catch {
    // Ignore storage read errors and fall back to empty list.
  }
  cachedIds = [];
  return cachedIds;
}

async function persistPinnedChatIds(ids: readonly string[]): Promise<void> {
  if (demoScopeActive) return;
  try {
    await SecureStore.setItemAsync(PINNED_CHATS_KEY, JSON.stringify(ids));
  } catch {
    // Non-fatal; in-memory state still updates.
  }
}

/** Keep operator pins out of a temporary demo account without erasing them. */
export function enterPinnedChatsDemoScope(): void {
  demoScopeActive = true;
  emit([]);
}

/** Restore the operator's durable pins after leaving a demo account. */
export async function exitPinnedChatsDemoScope(): Promise<void> {
  demoScopeActive = false;
  cachedIds = null;
  emit(await loadPinnedChatIds());
}

/** Drop in-memory pins at sign-out; durable operator pins remain untouched. */
export function resetPinnedChatsSession(): void {
  demoScopeActive = false;
  cachedIds = null;
  for (const listener of listeners) listener([]);
}

export async function togglePinnedChatId(chatId: string): Promise<boolean> {
  const current = await loadPinnedChatIds();
  const exists = current.includes(chatId);
  const next = exists
    ? current.filter((id) => id !== chatId)
    : [chatId, ...current].slice(0, MAX_PINNED_CHATS);
  emit(next);
  await persistPinnedChatIds(next);
  return !exists;
}

export function usePinnedChats() {
  const [pinnedIds, setPinnedIds] = useState<readonly string[]>(
    () => cachedIds ?? [],
  );

  useEffect(() => {
    listeners.add(setPinnedIds);
    void loadPinnedChatIds().then((ids) => {
      setPinnedIds(ids);
    });
    return () => {
      listeners.delete(setPinnedIds);
    };
  }, []);

  const isPinned = useCallback(
    (chatId: string) => pinnedIds.includes(chatId),
    [pinnedIds],
  );

  const togglePin = useCallback((chatId: string) => {
    void togglePinnedChatId(chatId);
  }, []);

  return { pinnedIds, isPinned, togglePin };
}
