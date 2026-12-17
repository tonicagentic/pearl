import { SessionStore, type ClientSessionState, type SessionStreamEvent } from "eve/client";
import { preferRenderableHydration, repairSessionHydration } from "./hydration-prefix.ts";
import { displayArchive, sourceKey } from "./transcript.ts";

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
  if (starts.length > turnLimit || (options.hasRowsBefore && starts.length)) {
    start = starts[Math.max(0, starts.length - turnLimit)]!;
    const line = streamLine(rows[start]!.event);
    while (start > 0) {
      const previous = rows[start - 1]!.event;
      if (previous.type === "turn.settled" || previous.type === "session.ended" ||
          previous.type === "turn.started") break;
      const previousLine = streamLine(previous);
      if (previous.type !== "delivery.admitted" && previous.type !== "delivery.consumed" &&
          (line == null || previousLine !== line)) break;
      start -= 1;
    }
  }

  return {
    rows: start === 0 ? rows : rows.slice(start),
    hasOlder: start > 0 || Boolean(options.hasRowsBefore),
  };
}

/** Never let a previous session's line numbers enter the current eve fold. */
export function projectChatWindow(
  rows: readonly IndexedSessionEvent[],
  session?: (ClientSessionState & { readonly _archiveStart?: number }) | null,
) {
  const transcript = displayArchive(rows);
  const marker = rows.findLastIndex(row => row.event.type === "session.started");
  const boundary = session?._archiveStart;
  const current = session && (boundary != null || (marker >= 0 && session.streamIndex > 0))
    ? rows.slice(Math.max(0, marker)).filter(row => row.eventIndex >= (boundary ?? 0))
    : [];
  const positioned = current.filter(({ event }) => streamLine(event) != null);
  const originals = positioned.map(row => row.event);
  let result = preferRenderableHydration(originals);
  const firstTurn = result.events.find(e => e.type === "turn.started");
  // A bounded tail may deliberately start at a later turn. A hole *inside*
  // that tail, however, can hide a settlement and revive an old interaction.
  let valid = result.events.every((event, i, events) => {
    const previous = events[i - 1];
    const position = event.meta.position;
    return previous?.meta.endOfLine === false
      ? previous.meta.position.line === position.line && previous.meta.position.index + 1 === position.index
      : position.index === 0;
  }) && result.events.at(-1)?.meta.endOfLine !== false &&
    !originals.some(event => event.meta.position.line >= (result.streamIndex ?? 0));
  const painted = new Set<string>();
  try {
    // Use the clients' actual hydration checks (including meta.next and event
    // versions). With no handle or observers this cannot open a connection.
    const { messages, events } = new SessionStore({ initialEvents: result.events }).snapshot;
    if (events.length !== result.events.length) valid = false;
    const parts = new Set(messages.flatMap(m => m.parts.map(p => "id" in p ? p.id : undefined)));
    const users = new Set(messages.filter(m => m.role === "user").map(m => m.id));
    for (const event of result.events) {
      if (event.type === "delivery.consumed" && users.has(`${event.data.deliveryId}:user`)) {
        painted.add(`delivery:${event.data.deliveryId}`);
      }
      if (event.type === "content.completed" && event.data.kind === "text" &&
          event.data.phase === "reply" && event.data.runId && !parts.has(event.data.partId)) {
        valid = false;
      }
      if (event.type === "content.completed" && parts.has(event.data.partId)) {
        painted.add(`part:${event.data.partId}`);
      }
      if (!firstTurn && (event.type === "interaction.opened" || event.type === "delivery.consumed" ||
          event.type === "content.completed")) valid = false;
    }
  } catch {
    valid = false;
  }
  if (!valid) {
    result = repairSessionHydration([]);
  }
  const replayIds: Record<string, string> = {};
  const live = new Set<number>();
  // A markerless legacy handle can replay its own stream, but its old rows
  // have no safe positional identity. Never write that prefix a second time.
  let replayThrough = marker < 0 && boundary == null ? session?.streamIndex ?? 0 : 0;
  for (const { event, eventIndex } of positioned) {
    // Repair can shift positions when it synthesizes an admission. Match
    // painted text only by its delivery/part within the isolated session.
    if (valid && ((event.type === "delivery.consumed" && painted.has(`delivery:${event.data.deliveryId}`)) ||
        (event.type === "content.completed" && painted.has(`part:${event.data.partId}`)))) {
      live.add(eventIndex);
    }
    if (event.meta.position.line >= (result.streamIndex ?? 0)) {
      if (event.type === "delivery.consumed" || event.type === "content.completed") {
        replayIds[sourceKey(event)!] = `event:${eventIndex}`;
      }
      if (event.meta.endOfLine !== false) {
        const next = event.meta.next;
        const after = event.meta.position.line + 1;
        replayThrough = Math.max(replayThrough, next != null && Number.isSafeInteger(next) && next >= after ? next : after);
      }
    }
  }
  const indices = new Map(positioned.map(row => [row.event, row.eventIndex]));
  return {
    events: result.events,
    eventIndices: result.events.map(event => indices.get(event) ?? null),
    streamIndex: result.streamIndex ?? 0,
    transcript,
    archive: displayArchive(rows.filter(row => !live.has(row.eventIndex))),
    replayIds, replayThrough,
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
