import type { ChatListItem } from "@/src/chats-client";

export type ChatHistorySearchFeed = {
  readonly active: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly hits: readonly ChatListItem[] | null;
};

export function historyEmptyLabel({
  search, offline, signedIn, chatsReady, chatsLoading, chatsError,
}: {
  search: ChatHistorySearchFeed;
  offline: boolean;
  signedIn: boolean;
  chatsReady: boolean;
  chatsLoading: boolean;
  chatsError?: string | null;
}): string {
  if (!signedIn) return "Sign in to see chats";
  if (search.active) {
    if (offline) return "No matches in saved chats";
    if (search.loading) return "Searching…";
    return search.error ?? "No matching chats";
  }
  if (offline) return "No chats saved on this device";
  if (chatsError) return "Couldn’t load history";
  if (chatsLoading || !chatsReady) return "Loading history…";
  return "No chats yet";
}
