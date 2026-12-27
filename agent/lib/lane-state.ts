import { defineState } from "eve/context";

import {
  laneNeedsImageSurface,
  type PearlLane,
} from "@/lib/pearl-lane";
import {
  currentTurnBudget,
  turnBudgetStatus,
} from "./turn-budget.ts";

/**
 * Lane chosen by the parent model router for this model call.
 * Model selection runs before tools (eve docs: dynamic-configuration
 * execution order), so tools read this to choose direct or deferred exposure.
 *
 * null = Auto was not used (pinned model / override) → expose all surfaces directly.
 */
export const pearlLaneState = defineState(
  "pearl.lane",
  (): PearlLane | null => null,
);

export function setPearlLane(lane: PearlLane | null): void {
  pearlLaneState.update(() => lane);
}

export function currentPearlLane(): PearlLane | null {
  return pearlLaneState.get();
}

/** Every tool stays reachable until the turn budget switches to synthesis. */
export function toolsAvailable(): boolean {
  let lane: PearlLane | null = null;
  try {
    lane = currentPearlLane();
  } catch {
    // Unit tests can invoke dynamic definitions without an eve context.
  }
  return !turnBudgetStatus(currentTurnBudget(), lane).synthesize;
}

/** Whether tools should be listed directly. Otherwise they remain deferred. */
export function toolSurfaceEnabled(): boolean {
  const lane = currentPearlLane();
  return (
    !turnBudgetStatus(currentTurnBudget(), lane).synthesize &&
    (lane === null || lane === "tools")
  );
}

export function analysisSurfaceEnabled(): boolean {
  const lane = currentPearlLane();
  return (
    !turnBudgetStatus(currentTurnBudget(), lane).synthesize &&
    (lane === null || lane === "analysis")
  );
}

export function imageSurfaceEnabled(turnHint?: string): boolean {
  const lane = currentPearlLane();
  return (
    !turnBudgetStatus(currentTurnBudget(), lane).synthesize &&
    laneNeedsImageSurface(lane, turnHint ?? "")
  );
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) =>
      part && typeof part === "object" && "text" in part
        ? String((part as { text?: unknown }).text ?? "")
        : typeof part === "string"
          ? part
          : "",
    )
    .join("\n");
}

/** Latest user text for image-tool gating inside defineDynamic. */
export function latestUserHint(
  messages: readonly { readonly role?: string; readonly content?: unknown }[],
): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role !== "user") continue;
    const text = contentText(message.content).trim();
    if (text && !text.startsWith("Client context:")) return text;
  }
  return "";
}
