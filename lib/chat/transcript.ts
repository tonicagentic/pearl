import type { SessionStreamEvent } from "eve/client";
import { historyEventTurns } from "./offline-history.ts";
import type { SpokenTurn } from "./spoken-turns.ts";

export type IndexedEvent = { readonly eventIndex: number; readonly event: SessionStreamEvent };

/** Stable identities survive overlap between pages, imports and a replacement session. */
export function mergeTranscript(...pages: (readonly SpokenTurn[])[]): SpokenTurn[] {
  const byId = new Map<string, SpokenTurn>();
  for (const page of pages) {
    for (const turn of page) {
      if (!byId.has(turn.id)) byId.set(turn.id, turn);
    }
  }
  return [...byId.values()];
}

export function displayArchive(rows: readonly IndexedEvent[]): SpokenTurn[] {
  return mergeTranscript(rows.flatMap(({ event, eventIndex }) =>
    historyEventTurns(event, eventIndex)));
}

/** Only for matching a replay within ONE session. Never compare text or turn IDs. */
export function sourceKey(event: SessionStreamEvent) {
  const position = event.meta?.position;
  return position ? `${position.line}:${position.index}:${event.type}` : undefined;
}

export type TranscriptSeed = {
  readonly eventIndices?: readonly (number | null)[];
  readonly archive?: readonly SpokenTurn[];
  /** Include the live text too, so a replacement has an immediate read-only copy. */
  readonly transcript?: readonly SpokenTurn[];
  /** Display-only rows waiting for their original line to be recovered. */
  readonly replayIds?: Readonly<Record<string, string>>;
  readonly replayThrough?: number;
};

type Cursor = { readonly sessionId: string; readonly streamIndex: number; readonly inbox?: string };
type SavedTail = TranscriptSeed & {
  readonly events: readonly SessionStreamEvent[];
  readonly session?: Cursor;
  readonly nextEventIndex?: number;
};

/** A newer cursor by itself never proves that this client's batch landed. */
export function confirmsBatch(
  fresh: SavedTail | null,
  batch: readonly IndexedEvent[],
  session?: Cursor,
) {
  if (!fresh?.eventIndices || !session || fresh.session?.sessionId !== session.sessionId ||
      fresh.session.streamIndex < session.streamIndex) return false;
  if (fresh.session.streamIndex === session.streamIndex && session.inbox != null &&
      fresh.session.inbox !== session.inbox) return false;
  const byIndex = new Map(fresh.eventIndices.map((index, i) => [index, fresh.events[i]]));
  return batch.every(({ eventIndex, event }) =>
    JSON.stringify(byIndex.get(eventIndex), sortedKeys) === JSON.stringify(event, sortedKeys));
}

/** Devices may flush the same lines at different intervals. Retry only an
 * exactly adjacent suffix, once, without changing any assigned row index. */
export function reconcileBatch(fresh: SavedTail | null, batch: readonly IndexedEvent[], session?: Cursor) {
  if (confirmsBatch(fresh, batch, session)) return [];
  if (!session || !fresh?.session || !batch.length || fresh.nextEventIndex == null ||
      fresh.session.sessionId !== session.sessionId) return null;
  const count = fresh.nextEventIndex - batch[0]!.eventIndex;
  if (count <= 0 || count >= batch.length) return null;
  const last = batch[count - 1]!.event.meta;
  const next = batch[count]!;
  if (!last?.position || !next.event.meta?.position ||
      last.endOfLine === false || next.eventIndex !== fresh.nextEventIndex ||
      next.event.meta.position.index !== 0 || next.event.meta.position.line !== fresh.session.streamIndex ||
      (last.next ?? last.position.line + 1) !== fresh.session.streamIndex ||
      !confirmsBatch(fresh, batch.slice(0, count), fresh.session)) return null;
  return batch.slice(count);
}

function sortedKeys(_key: string, value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}

export function remainingArchive(
  turns: readonly SpokenTurn[],
  events: readonly SessionStreamEvent[],
  replayIds?: TranscriptSeed["replayIds"],
): readonly SpokenTurn[] {
  if (!turns.length) return turns;
  const covered = new Set<string>();
  for (const event of events) {
    if (event.type === "delivery.consumed") {
      for (const turn of event.data.history ?? []) if (turn.id) covered.add(turn.id);
    }
    if (replayIds) {
      const id = replayIds[sourceKey(event) ?? ""];
      if (id) covered.add(id);
    }
  }
  return covered.size ? turns.filter(turn => !covered.has(turn.id)) : turns;
}
