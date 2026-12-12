/**
 * Lightweight streaming repetition-loop guard + step tool policy for the
 * quick-path route. Stops small models from filling a turn with repeated
 * sentences when a tool/prompt edge case causes degenerate looping.
 */

import type { PearlLane } from "@/lib/pearl-lane";

const MIN_UNIT_CHARS = 16;
const MAX_UNIT_CHARS = 240;
const REPEAT_THRESHOLD = 3;

export type RepeatGuardCheck =
  | { readonly tripped: false }
  | {
      readonly tripped: true;
      /** Non-repeating prefix before the duplicate copies started. */
      readonly cleanText: string;
      /** The repeated phrase that tripped the guard. */
      readonly repeatedPhrase: string;
    };

/**
 * Detect `>= REPEAT_THRESHOLD` consecutive trailing copies of any phrase of
 * length `MIN_UNIT_CHARS..MAX_UNIT_CHARS` (allowing optional spaces/newlines
 * between copies).
 */
export function detectTrailingRepetition(text: string): RepeatGuardCheck {
  const trimmedEnd = text.trimEnd();
  const len = trimmedEnd.length;
  if (len < MIN_UNIT_CHARS * REPEAT_THRESHOLD) {
    return { tripped: false };
  }

  const maxUnit = Math.min(MAX_UNIT_CHARS, Math.floor(len / REPEAT_THRESHOLD));
  // Check trailing tail units; matching from shortest to longest finds the
  // base repeating sentence even when many copies already accumulated.
  for (let unitLen = MIN_UNIT_CHARS; unitLen <= maxUnit; unitLen += 1) {
    const candidate = trimmedEnd.slice(len - unitLen);
    // Ignore pure whitespace or single repeated character punctuation (e.g. `---`).
    const trimmedCandidate = candidate.trim();
    if (trimmedCandidate.length < MIN_UNIT_CHARS) continue;
    if (/^(.)\1+$/.test(trimmedCandidate)) continue;

    let count = 1;
    let cursor = len - unitLen;
    while (cursor > 0) {
      // Skip optional horizontal/vertical whitespace between consecutive copies.
      let gapEnd = cursor;
      while (gapEnd > 0 && /\s/.test(trimmedEnd[gapEnd - 1]!)) {
        gapEnd -= 1;
      }
      const nextStart = gapEnd - unitLen;
      if (nextStart < 0) break;
      if (trimmedEnd.slice(nextStart, gapEnd) !== candidate) break;
      count += 1;
      cursor = nextStart;
    }

    if (count >= REPEAT_THRESHOLD) {
      // Keep at most the prefix before the repeating tail (plus one copy if
      // there was meaningful non-repeating content before it).
      const prefix = trimmedEnd.slice(0, cursor).trimEnd();
      return {
        tripped: true,
        cleanText: prefix,
        repeatedPhrase: trimmedCandidate,
      };
    }
  }

  return { tripped: false };
}

export const QUICK_VOICE_ACTIVE_TOOLS = [
  "web_search",
  "list_memories",
  "add_memory",
  "update_memory",
  "remove_memory",
  "get_profile",
  "generate_image",
  "propose_job_handoff",
  "start_eve_session",
  "escalate",
] as const;

export const MAX_QUICK_TOOL_ROUNDS = 4;

export type QuickStepPolicy =
  | {
      readonly activeTools: readonly (typeof QUICK_VOICE_ACTIVE_TOOLS)[number][];
      readonly toolChoice: "auto";
    }
  | { readonly toolChoice: "none" }
  | Record<string, never>;

/**
 * Step tool policy for `/api/chat/quick`.
 * - On fresh turn-1 `"voice"` / `"think"` prompts, keeps the lightweight
 *   personal-context + web + escalate surface open (`web_search`, memory CRUD,
 *   `get_profile`, `escalate`) so memory/reflection works without exposing all
 *   42 tools on ordinary greetings.
 * - On follow-up turns (`hasHistory: true`), leaves the full local tool surface
 *   open so short follow-ups ("Read the first one", "Connected, go ahead")
 *   never lose access to mail/calendar/drive/github/etc.
 * - After `MAX_QUICK_TOOL_ROUNDS`, switches to `toolChoice: "none"` to force
 *   final prose synthesis.
 */
export function resolveQuickStepPolicy(input: {
  readonly lane: PearlLane | null;
  readonly stepNumber: number;
  readonly toolRounds: number;
  readonly hasHistory?: boolean;
}): QuickStepPolicy {
  if (
    input.stepNumber === 0 &&
    !input.hasHistory &&
    (input.lane === "voice" || input.lane === "think")
  ) {
    return {
      activeTools: QUICK_VOICE_ACTIVE_TOOLS,
      toolChoice: "auto" as const,
    };
  }
  if (input.stepNumber > 0 && input.toolRounds >= MAX_QUICK_TOOL_ROUNDS) {
    return { toolChoice: "none" as const };
  }
  return {};
}
