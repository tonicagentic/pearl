import type { ChatListItem } from "@/src/chats-client";

export type ChatLane = "quick" | "durable";

export type JobHandoffReason = "attachments" | "escalate";

export type JobHandoffRequest = {
  readonly text: string;
  readonly hasAttachments: boolean;
  readonly reason: JobHandoffReason;
};

/** Durable lane (Jobs / `/chat?mode=job`) always bypasses the quick path. */
export function shouldRouteDirectlyToEve(lane: ChatLane): boolean {
  return lane === "durable";
}

/** Quick-only lane never silently falls through into eve — it offers a Job handoff. */
export function shouldTriggerJobHandoff(
  lane: ChatLane,
  quickOutcome: "answered" | "fallthrough",
): boolean {
  return lane === "quick" && quickOutcome === "fallthrough";
}

/** Default composer placeholder per execution lane (when no project is attached). */
export function composerPlaceholderForLane(lane: ChatLane): string {
  return lane === "durable" ? "Message agent" : "Ask Pearl";
}

/** True when a sidebar/history row represents a durable eve agent session. */
export function isDurableChatListItem(
  chat: Pick<
    ChatListItem,
    "mode" | "isAutomation" | "remoteAgentId" | "builtinSpecialistKey"
  >,
): boolean {
  if (chat.mode === "durable") return true;
  if (chat.mode === "quick") return false;
  return Boolean(
    chat.isAutomation || chat.remoteAgentId || chat.builtinSpecialistKey,
  );
}

/**
 * Header chrome action visibility for `/chat`.
 * Durable sessions omit the drawer trigger and New Chat button so the top bar
 * stays focused on Back + Thread identity + Computer.
 */
export function chatChromeActionVisibility(input: {
  readonly lane: ChatLane;
  readonly activeChatId: string | null;
  readonly activeProjectId: string | null;
  readonly historyOpen: boolean;
  readonly returnProjectId: string | null;
}): {
  readonly hideHistory: boolean;
  readonly hideNewChat: boolean;
  readonly hideComputer: boolean;
  readonly hideComputerSpacer: boolean;
} {
  const isDurable = input.lane === "durable";
  const hideThreadActions = !input.activeChatId;
  const hideComputer = hideThreadActions || Boolean(input.activeProjectId);
  const hideHistory =
    isDurable || input.historyOpen || Boolean(input.returnProjectId);
  const hideNewChat = isDurable || hideThreadActions;
  const hideComputerSpacer = hideComputer || (hideHistory && hideNewChat);
  return {
    hideHistory,
    hideNewChat,
    hideComputer,
    hideComputerSpacer,
  };
}

/**
 * Extract the muted shimmering status label for a quick-path waiting or local
 * tool status row so it renders via ThinkingIndicator instead of body prose.
 */
export function quickStatusLabelFromMetadata(
  custom: Record<string, unknown> | undefined,
  parts: readonly { readonly type?: string; readonly text?: unknown }[],
): string | null {
  if (!custom) return null;
  if (custom.waiting !== true && custom.toolStatus !== true) return null;
  const textPart = parts.find(
    (part) => part.type === "text" && typeof part.text === "string",
  );
  const label =
    typeof textPart?.text === "string" ? textPart.text.trim() : "";
  return label || null;
}

/**
 * Assistant footer (timestamp, sources, copy/quote/share, branch picker) stays
 * hidden until the assistant reply finishes loading/streaming.
 */
export function isAssistantFooterVisible(input: {
  readonly role: string;
  readonly statusType?: string;
  readonly custom?: Record<string, unknown>;
}): boolean {
  if (input.role === "assistant" && input.statusType === "running") {
    return false;
  }
  if (
    input.custom?.waiting === true ||
    input.custom?.toolStatus === true ||
    input.custom?.streaming === true
  ) {
    return false;
  }
  return true;
}
