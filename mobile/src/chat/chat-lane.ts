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
