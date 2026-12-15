"use client";

import { useEffect } from "react";
import { CHAT_ROUTE_SYNC_EVENT } from "@/app/_components/agent-chat-events";
import type { ActiveChat } from "@/lib/chat/types";

export function AgentChatRouteSync({
  activeChat,
  chatId,
}: {
  readonly activeChat: ActiveChat | null;
  readonly chatId: string | null;
}) {
  useEffect(() => {
    const detail = { activeChat, chatId };
    const target = window as Window & {
      __eveChatRouteSync?: typeof detail;
    };

    target.__eveChatRouteSync = detail;
    window.dispatchEvent(
      new CustomEvent(CHAT_ROUTE_SYNC_EVENT, {
        detail,
      }),
    );
    // A later visit must wait for its own detail, not hydrate the original
    // (possibly pre-PATCH) mode from a previous mount of the same chat.
    return () => {
      if (target.__eveChatRouteSync === detail) delete target.__eveChatRouteSync;
    };
  }, [activeChat, chatId]);

  return null;
}
