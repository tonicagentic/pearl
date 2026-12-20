import type { ChatListPage } from "@/lib/chat/types";

export type ChatListResponse = {
  readonly chats: readonly ChatListPage["items"][number][];
  readonly nextCursor: string | null;
};

export function chatListResponse(page: ChatListPage): ChatListResponse {
  return {
    chats: page.items,
    nextCursor: page.nextCursor,
  };
}
