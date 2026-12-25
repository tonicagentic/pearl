/**
 * Shared Pearl Auto lane heuristics and waiting labels.
 *
 * Used by the agent router, web/mobile waiting UI, and (via duplication lock
 * tests) the tool prefill gates. Pure: no I/O, no gateway calls.
 */

export type PearlLane = "voice" | "tools" | "analysis" | "think";

export const PEARL_LANE_LABELS: Record<PearlLane, string> = {
  voice: "Planning next moves",
  tools: "Checking your tools",
  analysis: "Reading the notes",
  think: "Thinking this through",
};

// Avoid bare "email"/"mail" — "companies to email" is a prospecting ask, not
// a mailbox tool ask. Prefer gmail/inbox or "my email" / "send an email".
const LIVE_INFO_CUES =
  /\b(right\s+now|latest|currently|today'?s\s+(?:news|weather|price|scores?|market)|who\s+won|what(?:'s|\s+is)\s+the\s+(?:best|latest|current|newest|top))\b/i;

export function hasPostHogCue(text: string): boolean {
  return /\bposthog\b/i.test(text);
}

const TOOL_CUES =
  /\b(calendar|gmail|inbox|my\s+e-?mails?|mailboxes?|send\s+(?:an?\s+)?e-?mail|weather|look\s*up|search|check\s+my|add\s+to|send\s+|schedule|remind(?:er|ers)?|contacts?|phone\s+number|notification|browser|open\s+the\s+page|fetch|goals?|working\s+toward|working\s+on|projects?|open\s+loops?|issues?|tasks?|automations?|capabilities?|project\s+files?|find\s+(?:the\s+)?file|mark\s+(?:it|this|that)?\s*done|google\s+drive|\bdrive\b|wiki|github|vercel|deployments?|pull\s+requests?|my\s+profile|my\s+memor(?:y|ies)|your\s+memor(?:y|ies)|what\s+(?:do\s+)?you\s+remember|remember\s+(?:that|this|about\s+me)|forget\s+(?:that|about)|what(?:'s|\s+is)\s+(?:at\s+risk|needing\s+my\s+attention)|what\s+needs\s+my\s+attention|who\s+needs\s+my\s+attention|hasn['’]?t\s+paid|still\s+unpaid|still\s+pending|spend(?:ing)?|spent|charges?|transactions?|bank\s+accounts?|balances?|bills?|subscriptions?|cash\s+flow|finances?|flights?|airfare|nonstop|hotels?|prices?|where\s+to\s+buy|open\s+now|opening\s+hours|hours\s+for|generate\s+(?:an?\s+)?image|draw\s+(?:an?\s+)?(?:image|picture))\b/i;

const ANALYSIS_CUES =
  /\b(summarize|analyse|analyze|diligence|contract|memo|briefing|financial|finance|legal|operations|ops\b|research\s+this|compare\s+these|review\s+this\s+(doc|document|pdf|deck|spreadsheet)|lead\s+list|lead\s+gen|prospect(?:ing|s)?|ideal\s+customer|\bICP\b|market\s+size|competitive\s+landscape|pricing\s+landscape|sales\s+prospecting|who\s+else\s+has|kinds\s+of\s+customers|icp_fit|outbound\s+list|fit\s+(?:over|matters)|targeted\s+(?:company\s+)?list|company\s+list|share(?:s|d)?\s+(?:that\s+)?pain|unplanned\s+compressor|customer\s+kinds|workspace\s+file)\b/i;

/** Research / GTM asks that must keep the Exa analysis surface even when a
 *  weak tool or prose cue also matches (e.g. "write the offer to a file",
 *  "not a list of companies to email"). */
const STRONG_ANALYSIS_CUES =
  /\b(lead\s+list|lead\s+gen|prospect(?:ing|s)?|ideal\s+customer|\bICP\b|market\s+size|competitive\s+landscape|pricing\s+landscape|sales\s+prospecting|who\s+else\s+has|kinds\s+of\s+customers|icp_fit|outbound\s+list|fit\s+(?:over|matters)|targeted\s+(?:company\s+)?list|company\s+list|share(?:s|d)?\s+(?:that\s+)?pain|unplanned\s+compressor|customer\s+kinds|diligence|summarize|analyse|analyze)\b/i;

const PROSE_CUES =
  /\b(draft|rewrite|revise|edit\s+this|think\s+(this|it)\s+through|help\s+me\s+write|write\s+(a|an|the|my)|tone|voice|essay|blog\s+post)\b/i;

const LONG_PASTE_CHARS = 1200;

/**
 * Classify the latest user text into a lane, or null when ambiguous.
 * A weak cue is not enough — leave null so tool surfaces stay open
 * (and eve auto() picks the model independently).
 */
export function classifyPearlHeuristic(text: string): PearlLane | null {
  const trimmed = text.trim();
  if (!trimmed) return "voice";

  const longPaste = trimmed.length >= LONG_PASTE_CHARS;
  const hasTool = hasPostHogCue(trimmed) || TOOL_CUES.test(trimmed) || LIVE_INFO_CUES.test(trimmed);
  const hasAnalysis = ANALYSIS_CUES.test(trimmed) || longPaste;
  const hasProse = PROSE_CUES.test(trimmed);
  const strongAnalysis = STRONG_ANALYSIS_CUES.test(trimmed);

  // Strong research / GTM cues need the Exa analysis surface. Prefer them over
  // prose ("Write the offer to a workspace file") and over tool false-positives.
  if (strongAnalysis) return "analysis";

  // Prose ask wins over a bare long paste (but not over strong analysis above).
  if (hasProse && !hasTool && !hasAnalysis) return "think";
  if (hasProse && !hasTool && hasAnalysis) return "analysis";
  if (hasTool && !hasProse && !hasAnalysis) return "tools";
  if (hasAnalysis && !hasTool && !hasProse) return "analysis";
  // Mixed tool + analysis without strong research phrasing → tools (gmail + glance).
  if (hasTool && hasAnalysis && !hasProse) return "tools";

  // Short chat with no action or writing cue.
  if (!hasTool && !hasAnalysis && !hasProse && trimmed.length < 280) {
    return "voice";
  }

  return null;
}

/** Waiting-UI label for the outgoing text. Always returns a string. */
export function waitingLabelForText(text: string): string {
  const lane = classifyPearlHeuristic(text);
  if (lane === "tools") {
    if (/\b(remind(?:er|ers)?)\b/i.test(text)) {
      return "Checking your reminders";
    }
    if (/\b(contacts?|phone\s+number)\b/i.test(text)) {
      return "Searching your contacts";
    }
    if (/\b(calendar|schedule)\b/i.test(text)) {
      return "Checking your calendar";
    }
    if (/\b(gmail|inbox|email|mail|send)\b/i.test(text)) {
      return "Checking your mail";
    }
    if (/\b(goals?|working\s+toward)\b/i.test(text)) {
      return "Checking your goals";
    }
    if (/\b(issues?|tasks?|open\s+loops?)\b/i.test(text)) {
      return "Checking your tasks";
    }
    if (/\b(project\s+files?|find\s+(?:the\s+)?file)\b/i.test(text)) {
      return "Listing project files";
    }
    if (/\b(automations?)\b/i.test(text)) {
      return "Listing your automations";
    }
    if (/\b(capabilities?)\b/i.test(text)) {
      return "Listing your capabilities";
    }
    if (/\b(projects?|working\s+on)\b/i.test(text)) {
      return "Listing your projects";
    }
    if (/\b(spending|spent|transactions?|bank\s+accounts?|balances?|bills?|subscriptions?|cash\s+flow|finances?)\b/i.test(text)) {
      return "Checking your finances";
    }
    if (/\b(flights?|airfare|nonstop)\b/i.test(text)) {
      return "Searching flights";
    }
    if (/\b(hotels?)\b/i.test(text)) {
      return "Searching hotels";
    }
    if (/\b(weather)\b/i.test(text)) return "Checking the weather";
    if (
      /\b(search|look\s*up|browser|fetch|open)\b/i.test(text) ||
      LIVE_INFO_CUES.test(text)
    ) {
      return "Looking that up";
    }
    return PEARL_LANE_LABELS.tools;
  }
  if (lane === "analysis") return PEARL_LANE_LABELS.analysis;
  if (lane === "think") return PEARL_LANE_LABELS.think;
  return PEARL_LANE_LABELS.voice;
}

/** Whether a lane should expose connection / web / browser tools. */
export function laneNeedsToolSurface(lane: PearlLane | null): boolean {
  // Ambiguous keeps specialist tools so a Decider upgrade is not empty-handed.
  return lane === null || lane === "tools";
}

/** Whether a lane should expose research / attachment tools. */
export function laneNeedsAnalysisSurface(lane: PearlLane | null): boolean {
  return lane === null || lane === "analysis";
}

/** Whether a lane should expose image / SVG generation. */
export function laneNeedsImageSurface(
  lane: PearlLane | null,
  turnText: string,
): boolean {
  if (
    /\b(image|illustration|logo|svg|icon|poster|graphic|photo|photograph|picture|drawing)\b/i.test(
      turnText,
    )
  ) {
    return true;
  }
  return lane === null;
}

/**
 * Max stored quick turns fed to the mini model per request. Full transcript
 * stays in the DB; only this trailing window is sent so long chats stay fast.
 * @deprecated Prefer {@link QUICK_PATH_MODEL_HISTORY_TURNS}.
 */
export const QUICK_PATH_MAX_TURNS = 40;

/** Trailing quick-turn window passed to the mini model (see quick route). */
export const QUICK_PATH_MODEL_HISTORY_TURNS = QUICK_PATH_MAX_TURNS;

/** Shorter window on cellular / slow links (client may request via historyTurns). */
export const QUICK_PATH_MODEL_HISTORY_TURNS_SLOW = 12;

/**
 * Asks that need the durable eve runtime (sandbox, browser, desktop, writes,
 * parked approvals, subagents, automation create/edit, image gen). Read-only
 * project file / automation list stays on the session-free local path; the
 * model still has an escalate tool for mutations.
 */
const DURABLE_RUNTIME_CUES =
  /\b(browser|desktop|sandbox|workspace\s+file|write\s+(?:a\s+)?(?:project\s+)?file|edit\s+(?:the\s+)?(?:project\s+)?file|write\s+(?:to\s+)?(?:the\s+)?project\s+file|subagent|delegate|create\s+(?:an?\s+)?automation|update\s+(?:an?\s+)?automation|delete\s+(?:an?\s+)?automation|enable\s+(?:an?\s+)?automation|disable\s+(?:an?\s+)?automation|open\s+(?:this\s+)?(?:in\s+)?(?:the\s+)?(?:browser|page)|screenshot|remote\s+desktop)\b/i;

export type QuickPathEligibility = {
  readonly text: string;
  /** Ignored — quick path stays available after an eve session exists. */
  readonly hasEveSession: boolean;
  readonly hasAttachments: boolean;
  readonly hasCustomAgent: boolean;
  readonly hasRemoteAgent: boolean;
  /** Ignored — project context no longer forces eve. */
  readonly hasProject: boolean;
  /** Ignored — pinned model no longer forces eve (quick always uses mini). */
  readonly hasPinnedModel: boolean;
  /** Ignored — long threads stay on quick; the API windows model history. */
  readonly quickTurnCount: number;
};

/**
 * Whether this send can use the session-free local chat path (everyday tools,
 * no durable eve workflow). Custom/remote agents, attachments, and
 * durable-runtime cues go to eve; session/project/pinned no longer block.
 */
export function canUseQuickPath(input: QuickPathEligibility): boolean {
  void input.hasEveSession;
  void input.hasProject;
  void input.hasPinnedModel;
  void input.quickTurnCount;
  if (input.hasAttachments) return false;
  if (input.hasCustomAgent) return false;
  if (input.hasRemoteAgent) return false;
  const trimmed = input.text.trim();
  if (!trimmed) return false;
  if (DURABLE_RUNTIME_CUES.test(trimmed)) return false;
  return true;
}
