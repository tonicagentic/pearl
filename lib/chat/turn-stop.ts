type StopEvent = {
  readonly type?: string;
  readonly data?: unknown;
};

export type CancellationNotice = {
  readonly text: string;
  readonly retry: boolean;
};

const BILLING_STOP = /subscribe|usage spend cap|payment failed|sign up to continue|billing is not configured/i;
const SECRET = /bearer |token|secret|password|authorization/i;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** A cancelled turn with no assistant reply. Retry only when this turn published nothing. */
export function cancellationNotice(events: readonly StopEvent[]): CancellationNotice | null {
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
  return {
    text: safe
      ? message
      : "Pearl stopped before it replied. Nothing from this turn was published.",
    retry: !writes && !(safe && BILLING_STOP.test(message)),
  };
}
