import type { SpokenTurn } from "@/lib/chat/spoken-turns";

export type LegacyTurn = Pick<SpokenTurn, "id" | "role" | "text">;

type Messages = readonly { metadata: { custom: Record<string, unknown> } }[];
const bySnapshot = new WeakMap<Messages, ReadonlyMap<string, number>>();

/** The eve adapter copies message.metadata into metadata.custom. Do not
 * suppress repeated text: it can be a distinct turn, even in the same call. */
export function historyIndexes(messages: Messages): ReadonlyMap<string, number> {
  const cached = bySnapshot.get(messages);
  if (cached) return cached;
  const indexes = new Map<string, number>();
  messages.forEach((message, index) => {
    const id = message.metadata.custom.historyId;
    if (typeof id === "string" && !indexes.has(id)) indexes.set(id, index);
  });
  bySnapshot.set(messages, indexes);
  return indexes;
}

export function remainingLegacyTurns(
  turns: readonly LegacyTurn[],
  messages: Messages,
): LegacyTurn[] {
  const seen = new Set(historyIndexes(messages).keys());
  return turns.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
