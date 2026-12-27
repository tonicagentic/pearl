/**
 * Lightweight streaming repetition-loop guard + step tool policy for the
 * quick-path route. Stops small models from filling a turn with repeated
 * sentences when a tool/prompt edge case causes degenerate looping.
 */

import type { PearlLane } from "@/lib/pearl-lane";
import { turnBudgetLimits } from "@/agent/lib/turn-budget";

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

export const QUICK_TOOLS_ACTIVE_TOOLS = [
  "search_shopping",
  "search_flights",
  "search_places",
  "search_hotels",
  "web_search",
  "get_weather",
  "list_mail_accounts",
  "get_gmail_mailbox_stats",
  "search_gmail_threads",
  "get_gmail_thread",
  "get_gmail_message",
  "list_gmail_labels",
  "list_gmail_drafts",
  "create_gmail_draft",
  "list_drive_files",
  "read_drive_file",
  "transcribe_drive_audio",
  "list_calendars",
  "list_calendar_events",
  "get_calendar_event",
  "create_calendar_event",
  "list_apple_calendar_events",
  "create_apple_calendar_event",
  "list_apple_reminders",
  "create_apple_reminder",
  "complete_apple_reminder",
  "search_apple_contacts",
  "list_finance_accounts",
  "get_spend_summary",
  "search_finance_transactions",
  "list_projects",
  "list_goals",
  "create_goal",
  "update_goal",
  "list_issues",
  "create_issue",
  "resolve_issue",
  "list_project_files",
  "read_project_file",
  "list_automations",
  "list_capabilities",
  "list_wiki_pages",
  "search_wiki",
  "read_wiki_page",
  "write_wiki_page",
  "list_routines",
  "read_routine",
  "list_responsibilities",
  "read_responsibility",
  "get_profile",
  "search_github_repositories",
  "get_github_file_contents",
  "get_github_issue",
  "get_github_pull_request",
  "list_vercel_teams",
  "list_vercel_projects",
  "get_vercel_project",
  "list_vercel_deployments",
  "get_vercel_deployment",
  "list_vercel_project_domains",
  "propose_job_handoff",
  "start_eve_session",
  "escalate",
] as const;

export const QUICK_ANALYSIS_ACTIVE_TOOLS = [
  "web_search",
  "list_projects",
  "list_project_files",
  "read_project_file",
  "list_wiki_pages",
  "search_wiki",
  "read_wiki_page",
  "list_gmail_drafts",
  "get_gmail_message",
  "get_gmail_thread",
  "read_drive_file",
  "list_drive_files",
  "transcribe_drive_audio",
  "search_github_repositories",
  "get_github_file_contents",
  "get_github_issue",
  "get_github_pull_request",
  "get_profile",
  "propose_job_handoff",
  "start_eve_session",
  "escalate",
] as const;

export const MAX_QUICK_TOOL_ROUNDS = 4;

const STRUCTURED_SEARCH_CUES = {
  search_shopping: /\b(shop|buy|price|deal|product|size|in stock|availability)\b/i,
  search_flights: /\b(flight|airfare|nonstop|layover|departure|arrival|iata|terminal)\b/i,
  search_places: /\b(near me|restaurant|cafe|bar|open now|hours|address|nearby|place)\b/i,
  search_hotels: /\b(hotel|lodging|stay|check-?in|check-?out|nightly|room)\b/i,
} as const;

export type QuickStepPolicy =
  | {
      readonly activeTools: readonly string[];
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
  readonly latestUserMessage?: string;
}): QuickStepPolicy {
  if (input.stepNumber === 0) {
    if (input.lane === "voice" || input.lane === "think") {
      return {
        activeTools: QUICK_VOICE_ACTIVE_TOOLS,
        toolChoice: "auto" as const,
      };
    }
    if (input.lane === "tools") {
      const activeTools = [...QUICK_TOOLS_ACTIVE_TOOLS];
      const text = input.latestUserMessage ?? "";
      const structuredTool = (
        Object.entries(STRUCTURED_SEARCH_CUES) as readonly [
          keyof typeof STRUCTURED_SEARCH_CUES,
          RegExp,
        ][]
      ).find(([, cue]) => cue.test(text))?.[0];
      if (structuredTool) {
        return {
          activeTools: activeTools.filter((toolName) => toolName !== "web_search"),
          toolChoice: "auto" as const,
        };
      }
      return {
        activeTools,
        toolChoice: "auto" as const,
      };
    }
    if (input.lane === "analysis") {
      return {
        activeTools: QUICK_ANALYSIS_ACTIVE_TOOLS,
        toolChoice: "auto" as const,
      };
    }
    // null lane keeps all tools open for ambiguous context-heavy follow-ups.
    if (input.lane === null && !input.hasHistory) {
      return {};
    }
    if (input.lane === null) {
      return {};
    }
    return {
      activeTools: QUICK_VOICE_ACTIVE_TOOLS,
      toolChoice: "auto" as const,
    };
  }
  const softToolRounds = Math.min(
    MAX_QUICK_TOOL_ROUNDS,
    input.lane === "voice" || input.lane === "think"
      ? 1
      : turnBudgetLimits(input.lane).softToolCalls,
  );
  if (input.stepNumber > 0 && input.toolRounds >= softToolRounds) {
    return { toolChoice: "none" as const };
  }
  return {};
}
