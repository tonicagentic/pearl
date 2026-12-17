import type { SessionStreamEvent } from "eve/client";

/** Recent turns painted on open. Older turns load when the list reaches them. */
export const HYDRATE_TURN_LIMIT = 24;

export type IndexedSessionEvent = {
  readonly eventIndex: number;
  readonly event: SessionStreamEvent;
};

function streamLine(event: SessionStreamEvent): number | null {
  const line = (
    event as {
      readonly meta?: { readonly position?: { readonly line?: unknown } };
    }
  ).meta?.position?.line;
  return typeof line === "number" && Number.isSafeInteger(line) ? line : null;
}

/**
 * Keep the latest complete turns. The cut is a `turn.started` (plus anything
 * else on that stream line, such as the delivery that opened the turn).
 * A fetch with no turn boundary is returned whole — it may be the open tail.
 */
export function selectTurnAlignedWindow(
  rows: readonly IndexedSessionEvent[],
  options: { readonly turnLimit?: number; readonly hasRowsBefore?: boolean } = {},
): { readonly rows: readonly IndexedSessionEvent[]; readonly hasOlder: boolean } {
  const turnLimit = options.turnLimit ?? HYDRATE_TURN_LIMIT;
  if (rows.length === 0) {
    return { rows, hasOlder: Boolean(options.hasRowsBefore) };
  }

  const starts: number[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index]!.event.type === "turn.started") starts.push(index);
  }

  let start = 0;
  if (starts.length > turnLimit) {
    start = starts[starts.length - turnLimit]!;
    const line = streamLine(rows[start]!.event);
    while (start > 0) {
      const previous = rows[start - 1]!.event;
      if (previous.type === "turn.settled" || previous.type === "session.ended") break;
      const previousLine = streamLine(previous);
      if (line == null || previousLine !== line) break;
      start -= 1;
    }
  }

  return {
    rows: start === 0 ? rows : rows.slice(start),
    hasOlder: start > 0 || Boolean(options.hasRowsBefore),
  };
}

/**
 * The active session's `session.started` may sit far above the tail. Prepend
 * it for the eve view, but do not treat the gap as a loaded prefix.
 */
export function attachSessionStarted(
  windowRows: readonly IndexedSessionEvent[],
  started: IndexedSessionEvent | null,
  hasOlder: boolean,
): {
  readonly rows: readonly IndexedSessionEvent[];
  readonly hydratedFromIndex: number;
  readonly hasOlder: boolean;
} {
  const tailIndex = windowRows[0]?.eventIndex ?? started?.eventIndex ?? 0;
  if (
    !started ||
    windowRows.some((row) => row.eventIndex === started.eventIndex)
  ) {
    return { rows: windowRows, hydratedFromIndex: tailIndex, hasOlder };
  }
  const gapped = windowRows.length > 0 && started.eventIndex + 1 < tailIndex;
  return {
    rows: [started, ...windowRows],
    hydratedFromIndex: gapped ? tailIndex : started.eventIndex,
    hasOlder: hasOlder || gapped,
  };
}
