/**
 * Live thinking-status derivation for web and mobile.
 *
 * Maps eve v27 stream events + assistant message parts into one user-facing
 * status phrase. Keeps the status line calm with dwell coalescing so rapid
 * deltas do not thrash the thinking-states swap (150ms + 50ms gap).
 */

import {
  extractPartialArgString,
  statusLabelForTool,
  type ActivityToolPart,
} from "./thread-activity.ts";
import { sanitizeReasoningHeading } from "./tool-display-format.ts";

export { extractPartialArgString };

/** Minimum visible hold before the next swap — responsive multi-tool cadence. */
export const THINKING_STATE_DWELL_MS = 900;
/** Live reasoning status (no ellipsis). */
export const DEFAULT_THINKING_LABEL = "Thinking";
/**
 * Opaque wait while the turn is running but nothing concrete is streaming —
 * Cursor's "Planning next moves" (pre-content and inter-tool gaps).
 */
export const PLANNING_NEXT_MOVES_LABEL = "Planning next moves";
const STILL_CONNECTING_LABEL = "Still connecting…";

export type ThinkingStatusType =
  | "running"
  | "complete"
  | "incomplete"
  | "requires-action"
  | string;

export type ThinkingMessagePart = {
  readonly type?: string;
  readonly text?: string;
  readonly toolName?: string;
  readonly args?: unknown;
  readonly argsText?: string;
  readonly label?: string;
  readonly status?: { readonly type?: ThinkingStatusType };
};

export type ThinkingStreamEvent = {
  readonly type?: string;
  readonly data?: {
    readonly runId?: string;
    readonly turnId?: string;
    readonly callId?: string;
    readonly interactionId?: string;
    readonly kind?: string;
    readonly name?: string;
    readonly outcome?: string;
    readonly request?: { readonly kind?: string };
    readonly changeId?: string;
    readonly taskId?: string;
    readonly label?: string;
  };
};

export type ThinkingAgentObservation = {
  readonly status?: string;
  readonly conversation?: {
    readonly messages?: readonly {
      readonly role?: string;
      readonly parts?: readonly ThinkingMessagePart[];
      readonly metadata?: { readonly status?: string };
    }[];
  };
};

export type ThinkingAgentSession = {
  readonly name?: string;
  readonly observation?: ThinkingAgentObservation;
};

export type DeriveLiveThinkingStateInput = {
  readonly events?: readonly ThinkingStreamEvent[];
  readonly parts?: readonly ThinkingMessagePart[];
  readonly agents?: Readonly<Record<string, ThinkingAgentSession>>;
  readonly statusType?: ThinkingStatusType;
  readonly waitingLabel?: string;
  readonly personWaitLabel?: string | null;
  /** When true, reply prose is already the trailing content — yield. */
  readonly answerPhase?: boolean;
  /**
   * When true, the store is still catching up (`status === "resuming"`).
   * Suppress tool / progress / planning chrome so historical call.input and
   * call.progress do not flash during a return to a long thread.
   */
  readonly catchingUp?: boolean;
  /**
   * Transport phase from `waiting-label.ts` (`idle | sending | stalled | connected`).
   * Keeps "Still connecting…" strictly scoped to unacknowledged pre-content waits.
   */
  readonly transportPhase?: "idle" | "sending" | "stalled" | "connected";
  /**
   * When true, show calm "Thinking" during pre-content instead of an empty void.
   */
  readonly showPreContentFallback?: boolean;
};

export type LiveThinkingState = {
  readonly label: string | undefined;
  readonly phase:
    | "idle"
    | "person-wait"
    | "compaction"
    | "retry"
    | "tool"
    | "subagent"
    | "reasoning"
    | "pre-content";
};

/**
 * Pull a concise topic from streaming reasoning. Prefer the latest markdown
 * `**Heading**`, then a short leading clause. Empty / whitespace → null.
 */
export function extractReasoningHeading(
  text: string | undefined,
  { maxLen = 48 }: { readonly maxLen?: number } = {},
): string | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  const headings = [...trimmed.matchAll(/\*\*([^*]{2,80})\*\*/g)];
  const lastHeading = headings.at(-1)?.[1]?.trim();
  if (lastHeading) {
    return clipPhrase(sanitizeReasoningHeading(lastHeading), maxLen);
  }

  const firstLine = trimmed.split(/\n+/)[0]?.trim() ?? "";
  if (!firstLine) return null;
  // Drop leading list markers / numbering.
  const cleaned = firstLine.replace(/^[-*•\d.)\s]+/, "").trim();
  if (!cleaned) return null;
  // Prefer a clause before a period / em dash when the line is long.
  const clause = cleaned.split(/(?<=[.!?])\s+| — | – |: /)[0]?.trim() ?? cleaned;
  if (clause.length < 3) return null;
  return clipPhrase(sanitizeReasoningHeading(clause), maxLen);
}

function clipPhrase(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  const slice = value.slice(0, maxLen - 1);
  const cut = Math.max(slice.lastIndexOf(" "), Math.floor(maxLen * 0.6));
  return `${slice.slice(0, cut).trimEnd()}…`;
}

function asToolPart(part: ThinkingMessagePart): ActivityToolPart | null {
  if (part.type !== "tool-call" || !part.toolName) return null;
  return {
    type: "tool-call",
    toolName: part.toolName,
    args: part.args,
    argsText: part.argsText,
    label: part.label,
    status: part.status,
  };
}

/** Latest non-empty `call.progress` label still tied to an unsettled call. */
function latestCallProgressLabel(
  events: readonly ThinkingStreamEvent[],
): string | undefined {
  const open = new Set<string>();
  const labels = new Map<string, string>();
  for (const event of events) {
    const callId = event.data?.callId;
    if (event.type === "call.started" || event.type === "call.requested") {
      if (callId) open.add(callId);
      continue;
    }
    if (event.type === "call.progress") {
      if (!callId) continue;
      open.add(callId);
      const label = event.data?.label;
      if (typeof label === "string" && label.trim()) {
        labels.set(callId, label.trim());
      }
      continue;
    }
    if (event.type === "call.settled") {
      if (callId) {
        open.delete(callId);
        labels.delete(callId);
      }
      continue;
    }
    if (event.type === "turn.settled" || event.type === "session.ended") {
      open.clear();
      labels.clear();
    }
  }
  for (const callId of [...open].reverse()) {
    const label = labels.get(callId);
    if (label) return label;
  }
  return undefined;
}

function latestOpenInteraction(
  events: readonly ThinkingStreamEvent[],
): ThinkingStreamEvent["data"] | null {
  const open = new Map<string, ThinkingStreamEvent["data"]>();
  for (const event of events) {
    if (event.type === "interaction.opened" && event.data?.interactionId) {
      open.set(event.data.interactionId, event.data);
      continue;
    }
    if (event.type === "interaction.settled" && event.data?.interactionId) {
      open.delete(event.data.interactionId);
      continue;
    }
    if (event.type === "turn.settled" || event.type === "session.ended") {
      open.clear();
    }
  }
  const last = [...open.values()].at(-1);
  return last ?? null;
}

function hasOpenCompaction(events: readonly ThinkingStreamEvent[]): boolean {
  let open = false;
  for (const event of events) {
    if (event.type === "context.started") open = true;
    else if (event.type === "context.settled") open = false;
    else if (event.type === "turn.settled" || event.type === "session.ended") {
      open = false;
    }
  }
  return open;
}

function hasPendingModelRetry(events: readonly ThinkingStreamEvent[]): boolean {
  let pending = false;
  for (const event of events) {
    if (event.type === "model.retried") pending = true;
    else if (
      event.type === "content.delta" ||
      event.type === "content.completed" ||
      event.type === "call.input" ||
      event.type === "call.requested" ||
      event.type === "call.started" ||
      event.type === "call.progress" ||
      event.type === "model.started" ||
      event.type === "model.settled" ||
      event.type === "turn.settled" ||
      event.type === "session.ended"
    ) {
      pending = false;
    }
  }
  return pending;
}

function runningToolLabel(
  parts: readonly ThinkingMessagePart[],
): string | undefined {
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const part = parts[i];
    if (part?.type !== "tool-call") continue;
    if (part.status?.type && part.status.type !== "running") continue;
    // Standalone cards (todos / write preview) own their chrome — skip the
    // generic tool status line so we do not fall through to Planning next moves.
    if (part.toolName === "todo" || part.toolName === "write_file") continue;
    const tool = asToolPart(part);
    if (!tool) continue;
    return statusLabelForTool(tool, { live: true });
  }
  return undefined;
}

/** Live todo / write cards own the turn chrome; clear Planning next moves. */
function hasLiveStandaloneCard(
  parts: readonly ThinkingMessagePart[],
): boolean {
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const part = parts[i];
    if (part?.type !== "tool-call") continue;
    if (part.status?.type && part.status.type !== "running") continue;
    if (part.toolName === "todo" || part.toolName === "write_file") {
      return true;
    }
  }
  return false;
}

function streamingReasoningLabel(
  parts: readonly ThinkingMessagePart[],
): string | undefined {
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const part = parts[i];
    if (part?.type !== "reasoning") continue;
    // Only in-flight reasoning owns the status line; settled Thought lives
    // in the timeline. Missing status is treated as live while the turn runs.
    if (part.status?.type && part.status.type !== "running") continue;
    const heading = extractReasoningHeading(part.text);
    return heading ?? DEFAULT_THINKING_LABEL;
  }
  return undefined;
}

/** True when some concrete live activity should own the status line. */
function hasActiveLiveWork(parts: readonly ThinkingMessagePart[]): boolean {
  return (
    streamingReasoningLabel(parts) !== undefined ||
    runningToolLabel(parts) !== undefined ||
    hasLiveStandaloneCard(parts)
  );
}

function hasVisibleWork(parts: readonly ThinkingMessagePart[]): boolean {
  return parts.some((part) => {
    if (part.type === "reasoning") return true;
    if (part.type === "tool-call") return true;
    if (part.type === "file" || part.type === "image" || part.type === "data") {
      return true;
    }
    return (
      part.type === "text" &&
      typeof part.text === "string" &&
      part.text.trim().length > 0
    );
  });
}

/**
 * True when the newest concrete part is answer content (text / media /
 * standalone card), scanning past empty text. Used so Planning next moves
 * does not flash back over a reply that already painted while the turn is
 * still marked running.
 */
export function hasTrailingAnswerContent(
  parts: readonly ThinkingMessagePart[],
): boolean {
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const part = parts[i];
    if (!part) continue;
    if (part.type === "tool-call" || part.type === "reasoning") return false;
    if (
      part.type === "text" &&
      typeof part.text === "string" &&
      part.text.trim().length > 0
    ) {
      return true;
    }
    if (part.type === "file" || part.type === "image" || part.type === "data") {
      return true;
    }
  }
  return false;
}

function activeChildLabel(
  agents: Readonly<Record<string, ThinkingAgentSession>> | undefined,
): string | undefined {
  if (!agents) return undefined;
  for (const agent of Object.values(agents)) {
    const observation = agent.observation;
    if (!observation || observation.status === "not-followed") continue;
    const messages = observation.conversation?.messages ?? [];
    const last = [...messages].reverse().find((message) => message.role === "assistant");
    if (!last) {
      if (agent.name) return `Working with ${agent.name}`;
      continue;
    }
    if (last.metadata?.status === "streaming" || last.metadata?.status === undefined) {
      const tool = runningToolLabel(last.parts ?? []);
      if (tool) return tool;
      if (agent.name) return `Working with ${agent.name}`;
    }
  }
  return undefined;
}

function latestTaskLabel(events: readonly ThinkingStreamEvent[]): string | undefined {
  let openName: string | undefined;
  for (const event of events) {
    if (event.type === "task.started") {
      openName = event.data?.name ?? "subagent";
      continue;
    }
    if (event.type === "child.opened") {
      openName = event.data?.name ?? openName ?? "subagent";
      continue;
    }
    if (event.type === "task.ended") {
      openName = undefined;
      continue;
    }
    if (event.type === "turn.settled" || event.type === "session.ended") {
      openName = undefined;
    }
  }
  return openName ? `Working with ${openName}` : undefined;
}

/**
 * Slice only events after the latest `turn.settled` / `session.ended` boundary
 * so live status derivation is O(current turn) instead of scanning full history.
 */
function currentTurnEvents(
  events: readonly ThinkingStreamEvent[],
): readonly ThinkingStreamEvent[] {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const type = events[i]?.type;
    if (type === "turn.settled" || type === "session.ended") {
      return i === events.length - 1 ? [] : events.slice(i + 1);
    }
  }
  return events;
}

/**
 * Opaque pre-content waits stay quiet — no "Planning next moves" line.
 * Concrete send labels (mail/calendar/weather/…) still surface.
 * "Still connecting…" is only permitted when transport has not yet connected
 * and no visible work has arrived for this turn.
 */
function resolvePreContentLabel(
  waitingLabel: string,
  options: {
    readonly allowStillConnecting: boolean;
    readonly fallbackThinking: boolean;
  },
): string | undefined {
  const trimmed = waitingLabel.trim();
  if (trimmed === STILL_CONNECTING_LABEL) {
    return options.allowStillConnecting
      ? STILL_CONNECTING_LABEL
      : options.fallbackThinking
        ? DEFAULT_THINKING_LABEL
        : undefined;
  }
  if (!trimmed) {
    return options.fallbackThinking ? DEFAULT_THINKING_LABEL : undefined;
  }
  if (trimmed === DEFAULT_THINKING_LABEL) {
    return options.fallbackThinking ? DEFAULT_THINKING_LABEL : undefined;
  }
  if (trimmed === PLANNING_NEXT_MOVES_LABEL) {
    return options.fallbackThinking ? DEFAULT_THINKING_LABEL : undefined;
  }
  return trimmed;
}

/**
 * Derive the live status phrase for the thinking indicator.
 * Returns `label: undefined` when the UI should yield to answer content.
 */
export function deriveLiveThinkingState(
  input: DeriveLiveThinkingStateInput,
): LiveThinkingState {
  const {
    events = [],
    parts = [],
    agents,
    statusType,
    waitingLabel = PLANNING_NEXT_MOVES_LABEL,
    personWaitLabel,
    answerPhase = false,
    catchingUp = false,
    transportPhase,
    showPreContentFallback = false,
  } = input;

  if (statusType === "requires-action") {
    return {
      phase: "person-wait",
      label: personWaitLabel ?? "Needs your approval",
    };
  }

  if (statusType !== "running" && statusType !== undefined) {
    return { phase: "idle", label: undefined };
  }

  if (answerPhase) {
    return { phase: "idle", label: undefined };
  }

  const turnEvents = currentTurnEvents(events);

  // A settled resume stays quiet so old steps do not replay. An open turn
  // still shows its current step, or Thinking when nothing has landed yet.
  if (catchingUp) {
    if (statusType === "running") {
      const progress = latestCallProgressLabel(turnEvents);
      if (progress) return { phase: "tool", label: progress };
      const tool = runningToolLabel(parts);
      if (tool) return { phase: "tool", label: tool };
      if (
        showPreContentFallback &&
        !hasVisibleWork(parts) &&
        !hasPendingModelRetry(turnEvents)
      ) {
        return { phase: "pre-content", label: DEFAULT_THINKING_LABEL };
      }
    }
    return { phase: "idle", label: undefined };
  }

  const open = latestOpenInteraction(turnEvents);
  if (open || personWaitLabel) {
    if (open?.request?.kind === "sign-in") {
      return { phase: "person-wait", label: personWaitLabel ?? "Sign in to continue" };
    }
    if (open?.request?.kind === "question") {
      return { phase: "person-wait", label: personWaitLabel ?? "Asking questions" };
    }
    return {
      phase: "person-wait",
      label: personWaitLabel ?? "Needs your approval",
    };
  }

  if (hasOpenCompaction(turnEvents)) {
    return { phase: "compaction", label: "Catching up on earlier messages" };
  }

  if (hasPendingModelRetry(turnEvents)) {
    return { phase: "retry", label: "Retrying model" };
  }

  // Subagent chrome lives on the in-transcript task row ("Waiting for
  // subagent" + live activity). Keep the bottom/top status line quiet so the
  // child's tool labels are not repeated here.
  if (
    activeChildLabel(agents) !== undefined ||
    latestTaskLabel(turnEvents) !== undefined
  ) {
    return { phase: "subagent", label: undefined };
  }

  const progress = latestCallProgressLabel(turnEvents);
  if (progress) {
    return { phase: "tool", label: progress };
  }

  const tool = runningToolLabel(parts);
  if (tool) {
    return { phase: "tool", label: tool };
  }

  const reasoning = streamingReasoningLabel(parts);
  if (reasoning) {
    return { phase: "reasoning", label: reasoning };
  }

  // Pre-content / inter-tool gap: "Still connecting…" is only allowed when
  // nothing has arrived yet AND transport is not already connected.
  if (!hasVisibleWork(parts)) {
    const connected =
      transportPhase === "connected" ||
      turnEvents.some(
        (event) =>
          event.type === "delivery.consumed" ||
          event.type === "turn.started" ||
          event.type === "model.started",
      );
    if (transportPhase === "stalled" && !connected) {
      return { phase: "pre-content", label: STILL_CONNECTING_LABEL };
    }
    return {
      phase: "pre-content",
      label: resolvePreContentLabel(waitingLabel, {
        allowStillConnecting: !connected,
        fallbackThinking: showPreContentFallback,
      }),
    };
  }

  if (!hasActiveLiveWork(parts) && !hasTrailingAnswerContent(parts)) {
    return {
      phase: "pre-content",
      label: resolvePreContentLabel(waitingLabel, {
        allowStillConnecting: false,
        fallbackThinking: false,
      }),
    };
  }

  return { phase: "idle", label: undefined };
}

/**
 * Pace thinking-state swaps to feel intentional.
 *
 * Each committed label stays visible for at least `dwellMs` (think-hold).
 * While holding, only the latest incoming label is kept in a single `pending`
 * slot — intermediates that arrive while we are behind the stream are
 * skipped. Clearing (`undefined`) is immediate so answer handoff does not wait.
 *
 * Call `nextFlushInMs()` after `next()` to schedule a single exact `setTimeout`
 * instead of polling with `setInterval`.
 */
export function createThinkingStateDweller({
  dwellMs = THINKING_STATE_DWELL_MS,
  now = () => Date.now(),
}: {
  readonly dwellMs?: number;
  readonly now?: () => number;
} = {}) {
  let held: string | undefined;
  let heldAt = 0;
  /** Latest label waiting to replace `held` once the dwell window elapses. */
  let pending: string | undefined;

  return {
    next(label: string | undefined, t = now()): string | undefined {
      if (label === held) {
        pending = undefined;
        return held;
      }
      // Clearing (undefined) is immediate — answer handoff should not wait.
      if (label === undefined) {
        held = undefined;
        pending = undefined;
        heldAt = t;
        return undefined;
      }
      if (held === undefined) {
        held = label;
        heldAt = t;
        pending = undefined;
        return held;
      }
      if (t - heldAt >= dwellMs) {
        held = label;
        heldAt = t;
        pending = undefined;
        return held;
      }
      // Overwrite pending so only the newest behind-the-stream label survives.
      pending = label;
      return held;
    },
    flush(t = now()): string | undefined {
      if (pending === undefined) return held;
      if (t - heldAt < dwellMs) return held;
      held = pending;
      heldAt = t;
      pending = undefined;
      return held;
    },
    /** Remaining ms until a queued `pending` label can flush, or `null` if idle. */
    nextFlushInMs(t = now()): number | null {
      if (pending === undefined) return null;
      return Math.max(0, dwellMs - (t - heldAt));
    },
    peek(): string | undefined {
      return held;
    },
  };
}
