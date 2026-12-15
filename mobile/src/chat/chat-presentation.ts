import type { ChatListItem } from "@/src/chats-client";

/** Compatibility mode describes delegation, never whether an eve session exists. */
export function isJobListItem(
  chat: Pick<ChatListItem, "mode" | "isAutomation" | "remoteAgentId" | "builtinSpecialistKey">,
): boolean {
  if (chat.mode) return chat.mode === "durable";
  return Boolean(chat.isAutomation || chat.remoteAgentId || chat.builtinSpecialistKey);
}

export function chatChromeActionVisibility(input: {
  readonly isJob: boolean;
  readonly activeChatId: string | null;
  readonly activeProjectId: string | null;
  readonly historyOpen: boolean;
  readonly returnProjectId: string | null;
}) {
  const hideComputer = !input.activeChatId || Boolean(input.activeProjectId);
  const hideHistory = input.isJob || input.historyOpen || Boolean(input.returnProjectId);
  const hideNewChat = input.isJob || !input.activeChatId;
  return {
    hideHistory,
    hideNewChat,
    hideComputer,
    hideComputerSpacer: hideComputer || (hideHistory && hideNewChat),
  };
}

/** Timestamp, sources and copy/quote/share stay hidden until the reply settles. */
export function isAssistantFooterVisible(input: {
  readonly role: string;
  readonly statusType?: string;
  readonly custom?: Record<string, unknown>;
}): boolean {
  return !(input.role === "assistant" && input.statusType === "running") &&
    input.custom?.waiting !== true &&
    input.custom?.toolStatus !== true &&
    input.custom?.streaming !== true;
}
