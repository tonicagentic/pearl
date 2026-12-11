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
