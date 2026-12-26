import type { SessionStreamEvent } from "eve/client";
import { archiveSpokenTurns } from "./archive.ts";
import type { ChatArchiveEntry, ChatArchivePage } from "./shared-client-types.ts";
import type { SpokenTurn } from "./spoken-turns.ts";
import { remainingArchive, sourceKey, type TranscriptSeed } from "./transcript.ts";

export type ScrollbackTurn = SpokenTurn & {
  readonly archiveSource?: Pick<ChatArchiveEntry, "sessionId" | "line" | "slot">;
};

export function isHistoryCursor(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function archiveHistoryPath(chatId: string, before: number) {
  return `/api/chats/${encodeURIComponent(chatId)}?history=archive&archiveBefore=${before}`;
}

/** An older server may answer with its normal { chat } payload. */
export function readArchivePage(payload: unknown): ChatArchivePage | null {
  const archive = (payload as { archive?: Partial<ChatArchivePage> } | null)?.archive;
  return Array.isArray(archive?.entries) ? { entries: archive.entries, nextBefore: archive.nextBefore ?? null } : null;
}

export function nextArchiveCursor(page: ChatArchivePage, before: number) {
  // The endpoint orders by occurrence time, with sequence as the tie-breaker.
  // A backfill can assign a higher sequence to an older message.
  return isHistoryCursor(page.nextBefore) && page.nextBefore !== before ? page.nextBefore : null;
}

export function archiveHistoryTurns(page: ChatArchivePage): ScrollbackTurn[] {
  return page.entries.flatMap(entry => {
    // Voice/quick turns are already delivered, with their original IDs, by
    // spokenTurns/quickTurns. Non-message facts aren't conversation bubbles.
    if (typeof entry?.id !== "string" || /^(spoken|quick):/.test(entry.id) ||
        entry.fact?.kind !== "message" || !Array.isArray(entry.fact.references) ||
        typeof entry.fact.text !== "string" ||
        (entry.fact.role !== "user" && entry.fact.role !== "assistant")) return [];
    return archiveSpokenTurns([entry]).map(turn => ({
      ...turn,
      archiveSource: { sessionId: entry.sessionId, line: entry.line, slot: entry.slot },
    }));
  });
}

/** Dedupe archive and old event pages by identity, not text. Keep existing
 * bubbles when pages overlap so the scroll anchor stays mounted. */
export function newScrollbackTurns(
  incoming: readonly ScrollbackTurn[],
  existing: readonly ScrollbackTurn[],
): ScrollbackTurn[] {
  const ids = new Set(existing.map(turn => turn.id));
  return incoming.filter(turn => {
    if (ids.has(turn.id)) return false;
    ids.add(turn.id);
    return true;
  });
}

/** A partial archive can leave legacy-only rows between already loaded rows.
 * Insert those using absolute indexes without reordering the archive lane. */
export function mergeLegacyScrollback(
  legacy: readonly ScrollbackTurn[],
  existing: readonly ScrollbackTurn[],
): ScrollbackTurn[] {
  const index = (turn: ScrollbackTurn) => /^event:(\d+)$/.exec(turn.id)?.[1];
  const merged: ScrollbackTurn[] = [];
  let offset = 0;
  for (const turn of newScrollbackTurns(legacy, existing)) {
    const position = index(turn);
    if (position != null) {
      let end = offset;
      for (let i = offset; i < existing.length; i += 1) {
        const earlier = index(existing[i]!);
        if (earlier == null) continue;
        if (Number(earlier) > Number(position)) break;
        end = i + 1;
      }
      while (offset < end) merged.push(existing[offset++]!);
    }
    merged.push(turn);
  }
  return [...merged, ...existing.slice(offset)];
}

/** Keep archive pages out of the eve fold. Suppress a paged copy only if its
 * original position reappears in that same session's live stream. */
export function remainingScrollback(
  turns: readonly ScrollbackTurn[],
  events: readonly SessionStreamEvent[],
  sessionId?: string,
  replayIds?: TranscriptSeed["replayIds"],
): readonly ScrollbackTurn[] {
  if (!sessionId || !turns.some(turn => turn.archiveSource?.sessionId === sessionId && turn.archiveSource.line != null)) {
    return remainingArchive(turns, events, replayIds);
  }
  const positions = new Set(events.flatMap(event => sourceKey(event) ?? []));
  const remaining = turns.filter(turn => {
    const source = turn.archiveSource;
    if (source?.sessionId !== sessionId || source.line == null || source.slot == null) return true;
    const type = turn.role === "user" ? "delivery.consumed" : "content.completed";
    return !positions.has(`${source.line}:${source.slot}:${type}`);
  });
  return remainingArchive(remaining, events, replayIds);
}
