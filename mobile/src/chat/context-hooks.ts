import { useContext } from "react";
import {
  ActiveChatActionsContext,
  ActiveChatContext,
  ChatListContext,
  type ActiveChatActionsValue,
  type ActiveChatContextValue,
  type ChatListContextValue,
  type ChatsContextValue,
} from "./context-value";

/** Recents list + list mutations — does not re-render on active-store churn. */
export function useChatList(): ChatListContextValue {
  const context = useContext(ChatListContext);
  if (!context) {
    throw new Error("useChatList must be used within ChatsProvider.");
  }
  return context;
}

/** Active session store / turns — does not re-render on list-only updates. */
export function useActiveChat(): ActiveChatContextValue {
  const context = useContext(ActiveChatContext);
  if (!context) {
    throw new Error("useActiveChat must be used within ChatsProvider.");
  }
  return context;
}

/** Stable active-chat callbacks — does not re-render on streaming/title churn. */
export function useActiveChatActions(): ActiveChatActionsValue {
  const context = useContext(ActiveChatActionsContext);
  if (!context) {
    throw new Error("useActiveChatActions must be used within ChatsProvider.");
  }
  return context;
}

/** Combined list + active chat (re-renders on either). Prefer narrow hooks. */
export function useChats(): ChatsContextValue {
  return { ...useChatList(), ...useActiveChat() };
}