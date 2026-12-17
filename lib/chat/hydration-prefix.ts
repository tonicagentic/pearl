import type { ClientSessionState, SessionStreamEvent } from "eve/client";

type PositionedEvent = {
  readonly event: SessionStreamEvent;
  readonly line: number;
  readonly index: number;
  readonly order: number;
};

function streamPosition(
  event: SessionStreamEvent,
): { readonly line: number; readonly index: number } | null {
  const position = (
    event as {
      readonly meta?: {
        readonly position?: { readonly line?: unknown; readonly index?: unknown };
      };
    }
  ).meta?.position;
  if (
    !position ||
    typeof position.line !== "number" ||
    typeof position.index !== "number" ||
    !Number.isSafeInteger(position.line) ||
    !Number.isSafeInteger(position.index)
  ) {
    return null;
  }
  return { line: position.line, index: position.index };
}

function closesLine(event: SessionStreamEvent): boolean {
  return (
    (event as { readonly meta?: { readonly endOfLine?: unknown } }).meta
      ?.endOfLine !== false
  );
}

function cursorAfter(event: SessionStreamEvent, line: number): number {
  const next = (event as { readonly meta?: { readonly next?: unknown } }).meta
    ?.next;
  if (typeof next === "number" && Number.isSafeInteger(next) && next >= line + 1) {
    return next;
  }
  return line + 1;
}

function deliveryIdOf(event: SessionStreamEvent): string | null {
  const deliveryId = (event as { readonly data?: { readonly deliveryId?: unknown } })
    .data?.deliveryId;
  return typeof deliveryId === "string" ? deliveryId : null;
}

function withPosition(
  event: SessionStreamEvent,
  position: { readonly line: number; readonly index: number },
): SessionStreamEvent {
  const meta =
    ((event as unknown as { readonly meta?: Record<string, unknown> }).meta) ??
    {};
  return {
    ...event,
    meta: { ...meta, position },
  } as SessionStreamEvent;
}

/**
 * `delivery.consumed` only updates a delivery that was already admitted.
 * Presence mirrors saved the consumed row and not the admission, so the
 * user text never became a message. Insert the missing admission on the
 * same line, just before the consumed event.
 */
function admitMissingDeliveries(
  events: readonly SessionStreamEvent[],
): SessionStreamEvent[] {
  const admitted = new Set<string>();
  for (const event of events) {
    if (event.type !== "delivery.admitted") continue;
    const deliveryId = deliveryIdOf(event);
    if (deliveryId) admitted.add(deliveryId);
  }

  const next = [...events];
  for (let index = 0; index < next.length; index += 1) {
    const event = next[index]!;
    if (event.type !== "delivery.consumed") continue;
    const deliveryId = deliveryIdOf(event);
    if (!deliveryId || admitted.has(deliveryId)) continue;
    const position = streamPosition(event);
    if (!position) continue;

    for (let later = index; later < next.length; later += 1) {
      const other = next[later]!;
      const otherPosition = streamPosition(other);
      if (
        !otherPosition ||
        otherPosition.line !== position.line ||
        otherPosition.index < position.index
      ) {
        continue;
      }
      next[later] = withPosition(other, {
        line: otherPosition.line,
        index: otherPosition.index + 1,
      });
    }

    next.splice(
      index,
      0,
      withPosition(
        {
          type: "delivery.admitted",
          data: { deliveryId },
          meta: { endOfLine: false },
        } as SessionStreamEvent,
        position,
      ),
    );
    admitted.add(deliveryId);
    index += 1;
  }

  return next;
}

function orderedEvents(events: readonly SessionStreamEvent[]): PositionedEvent[] {
  const positioned: PositionedEvent[] = [];
  for (let order = 0; order < events.length; order += 1) {
    const event = events[order]!;
    const position = streamPosition(event);
    if (!position) continue;
    positioned.push({ event, order, ...position });
  }

  positioned.sort(
    (left, right) =>
      left.line - right.line || left.index - right.index || left.order - right.order,
  );

  const deduped: PositionedEvent[] = [];
  for (const item of positioned) {
    const previous = deduped[deduped.length - 1];
    if (previous && previous.line === item.line && previous.index === item.index) {
      if (closesLine(item.event) || !closesLine(previous.event)) {
        deduped[deduped.length - 1] = item;
      }
      continue;
    }
    deduped.push(item);
  }
  return deduped;
}

function eventHasVisibleText(event: SessionStreamEvent): boolean {
  if (event.type === "delivery.consumed") {
    const parts = (event.data as { readonly parts?: unknown }).parts;
    if (!Array.isArray(parts)) return false;
    return parts.some((part) => {
      if (!part || typeof part !== "object") return false;
      const text = (part as { readonly text?: unknown }).text;
      return typeof text === "string" && text.trim().length > 0;
    });
  }
  if (event.type !== "content.completed") return false;
  const data = event.data as { readonly kind?: unknown; readonly value?: unknown };
  return data.kind === "text" && typeof data.value === "string" && data.value.trim().length > 0;
}

function hasVisibleText(events: readonly SessionStreamEvent[]): boolean {
  return events.some(eventHasVisibleText);
}

/** Line-contiguous runs. A hole starts a new run instead of discarding the tail. */
function contiguousSegments(
  events: readonly SessionStreamEvent[],
): SessionStreamEvent[][] {
  const segments: SessionStreamEvent[][] = [];
  let current: SessionStreamEvent[] = [];
  let covered: number | null = null;
  for (const item of orderedEvents(events)) {
    if (covered !== null && item.line > covered) {
      if (current.length > 0) segments.push(current);
      current = [];
      covered = null;
    }
    if (covered !== null && item.line < covered) continue;
    current.push(item.event);
    if (closesLine(item.event)) covered = cursorAfter(item.event, item.line);
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

/**
 * eve hydrates `initialEvents` as a forward-only stream prefix. A presence
 * mirror that lands at event index 0 with a later line makes eve drop every
 * earlier line, and a saved line past a hole (the missing interaction.opened)
 * advances the resume cursor over that hole. Return the contiguous prefix and
 * the next line resume should read.
 */
export function repairSessionHydration(
  events: readonly SessionStreamEvent[],
  session?: ClientSessionState | null,
): {
  readonly events: readonly SessionStreamEvent[];
  readonly streamIndex: number | undefined;
} {
  const deduped = orderedEvents(events);

  const prefix: SessionStreamEvent[] = [];
  let covered: number | null = null;
  for (const item of deduped) {
    // A hole ahead of the cursor: stop so resume can read the missing line.
    if (covered !== null && item.line > covered) break;
    // `meta.next` can jump past empty source lines. Events saved on those
    // jumped-over lines overlap the covered range and make SessionStore throw
    // ("Saved events overlap source lines already covered…"). Skip them;
    // never rewind `covered` by accepting a later, lower line.
    if (covered !== null && item.line < covered) continue;
    prefix.push(item.event);
    if (closesLine(item.event)) covered = cursorAfter(item.event, item.line);
  }

  const hydratedEvents = admitMissingDeliveries(prefix);

  const saved = session?.streamIndex;
  const streamIndex =
    covered == null
      ? saved
      : saved == null
        ? covered
        : Math.min(saved, covered);

  return { events: hydratedEvents, streamIndex };
}

/**
 * Prefer a transcript the thread can paint. A hole in front of the recent
 * text used to keep an empty prefix and wait for resume to fill it. When that
 * prefix has no message text, keep the later contiguous run and resume from
 * its end. `session.started` stays in front when it sits on an earlier line
 * so the view is not left `new`.
 */
export function preferRenderableHydration(
  events: readonly SessionStreamEvent[],
  session?: ClientSessionState | null,
): {
  readonly events: readonly SessionStreamEvent[];
  readonly streamIndex: number | undefined;
} {
  const repaired = repairSessionHydration(events, session);
  if (hasVisibleText(repaired.events) || !hasVisibleText(events)) return repaired;

  const segments = contiguousSegments(events);
  let suffix: readonly SessionStreamEvent[] = [];
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index]!;
    if (hasVisibleText(segment)) {
      suffix = segment;
      break;
    }
  }
  if (suffix.length === 0) return repaired;

  const repairedSuffix = repairSessionHydration(suffix, null);
  const chosen = hasVisibleText(repairedSuffix.events) ? repairedSuffix.events : suffix;
  const started = events.find((event) => event.type === "session.started");
  const withStarted =
    started && !chosen.includes(started) ? [started, ...chosen] : chosen;
  return {
    events: withStarted,
    streamIndex: repairedSuffix.streamIndex ?? session?.streamIndex,
  };
}

/**
 * A synthesized `delivery.admitted` lets eve paint user text, but the live
 * writer must not resume from that invented line when the real text is on
 * it. Dropping the line is only safe when earlier events already show text.
 */
export function keepVisibleHydration(
  hydrated: {
    readonly events: readonly SessionStreamEvent[];
    readonly streamIndex: number | undefined;
  },
  originals: readonly SessionStreamEvent[],
): {
  readonly events: readonly SessionStreamEvent[];
  readonly streamIndex: number | undefined;
} {
  const persisted = new Set(originals);
  const missing = hydrated.events.find((event) => !persisted.has(event));
  const missingLine = missing ? streamPosition(missing)?.line : undefined;
  if (missingLine == null) return hydrated;
  const kept = hydrated.events.filter((event) => {
    const line = streamPosition(event)?.line;
    return line == null || line < missingLine;
  });
  if (!hasVisibleText(kept)) return hydrated;
  const covered = hydrated.streamIndex;
  return {
    events: kept,
    streamIndex:
      covered == null ? missingLine : Math.min(covered, missingLine),
  };
}
