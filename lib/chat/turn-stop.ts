import { billingStopMessage, type BillingSendStatus } from "../billing/send-access.ts";

type StopEvent = {
  readonly type?: string;
  readonly data?: unknown;
};

export type CancellationNotice = {
  readonly text: string;
  readonly retry: boolean;
};

export type CancellationBilling = BillingSendStatus;

const BILLING_STOP = /subscribe|usage spend cap|payment failed|sign up to continue|billing is not configured/i;
const SECRET = /bearer |token|secret|password|authorization/i;
const USER_INTERRUPTED = /new (message|turn)|another (message|turn)|superseded|interrupted by user|cancelled by user|aborted by user|follow[- ]?up/i;
const FOLLOW_UP_QUESTION =
  /^(what happened|what just happened|why did you stop|why did it stop|why'?d you stop|did you stop)\??$/i;

/** Status questions after a stopped or unfinished turn, such as "what happened?". */
export function isFollowUpQuestion(text: string): boolean {
  return FOLLOW_UP_QUESTION.test(text.trim());
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** A cancelled turn with no assistant reply. Retry only when this turn published nothing. */
export function cancellationNotice(
  events: readonly StopEvent[],
  billing?: CancellationBilling | null,
): CancellationNotice | null {
  let started = -1;
  let settled: Record<string, unknown> | null = null;
  let writes = false;
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type === "turn.started") {
      started = index;
      break;
    }
    if (event?.type === "call.started") writes = true;
    if (event?.type === "turn.settled" && !settled) settled = record(event.data);
  }
  if (started < 0 || settled?.outcome !== "cancelled") return null;
  for (let index = started; index < events.length; index += 1) {
    if (events[index]?.type === "call.started") writes = true;
  }
  const error = record(settled.error);
  const message = typeof error?.message === "string" ? error.message.trim() : "";
  const safe = message.length > 0 && message.length <= 400 && !SECRET.test(message);
  const userInterrupted = safe && USER_INTERRUPTED.test(message);
  // Hook cancels settle with outcome "cancelled" and often omit error.message.
  // When billing status is not allowed, the status message is the real stop.
  const billingText = userInterrupted ? null : billingStopMessage(billing);
  return {
    text: userInterrupted
      ? "Previous response stopped because you sent another message."
      : billingText
      ? billingText
      : safe
      ? message
      : "Pearl stopped before it replied. Nothing from this turn was published.",
    retry:
      !userInterrupted &&
      !writes &&
      !billingText &&
      !(safe && BILLING_STOP.test(message)),
  };
}

type StopMessage = {
  readonly role: string;
  readonly parts: readonly unknown[];
  readonly metadata?: { readonly turnId?: string };
};

/** True when the latest settled turn was cancelled and produced no assistant message. */
export function cancelledTurnWithoutReply(
  events: readonly StopEvent[],
  messages: readonly StopMessage[],
): boolean {
  let settled: { readonly outcome?: unknown; readonly turnId?: unknown } | null =
    null;
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type === "turn.started") return false;
    if (event?.type !== "turn.settled") continue;
    const data = event.data;
    settled =
      data && typeof data === "object"
        ? (data as { readonly outcome?: unknown; readonly turnId?: unknown })
        : null;
    break;
  }
  if (settled?.outcome !== "cancelled" || typeof settled.turnId !== "string") {
    return false;
  }
  const turnId = settled.turnId;
  return !messages.some(
    (message) =>
      message.role === "assistant" &&
      message.metadata?.turnId === turnId &&
      message.parts.length > 0,
  );
}

/**
 * Keep "what happened?" follow-ups local after a cancelled turn with no reply.
 * Prevents a second paid run for explanatory copy we already know.
 */
export function shortCircuitCancellationFollowUp(input: {
  readonly text: string;
  readonly events: readonly StopEvent[];
  readonly messages: readonly StopMessage[];
  readonly billing?: CancellationBilling | null;
}): string | null {
  if (!isFollowUpQuestion(input.text)) return null;
  if (!cancelledTurnWithoutReply(input.events, input.messages)) return null;
  return (
    cancellationNotice(input.events, input.billing)?.text ??
    "Previous response stopped before it replied."
  );
}
