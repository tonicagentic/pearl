import { historyEventTurns } from "./offline-history.ts";
import { quickTurnsAsHistory } from "./quick-turns.ts";
import type { SpokenTurn } from "./spoken-turns.ts";

/** Byte budget for one import, not a limit on saved scrollback or active eve context. */
export const HISTORY_IMPORT_BYTES = 64 * 1024;

function boundedSuffix(turns: SpokenTurn[]): SpokenTurn[] {
  let remaining = HISTORY_IMPORT_BYTES - 2;
  const suffix: SpokenTurn[] = [];
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i]!;
    const size = Buffer.byteLength(JSON.stringify(turn)) + 1;
    if (size > remaining) {
      // A giant last line must not permanently block import. Its excerpt is
      // explicitly a different receipt; the source is never replaced.
      if (!suffix.length) {
        const excerpt = { ...turn, id: `excerpt:${turn.id}` };
        let length = Math.min(turn.text.length, HISTORY_IMPORT_BYTES);
        while (length > 0) {
          excerpt.text = `…${turn.text.slice(-length)}`;
          if (Buffer.byteLength(JSON.stringify(excerpt)) <= remaining) {
            suffix.push(excerpt);
            break;
          }
          length = Math.floor(length / 2);
        }
      }
      break;
    }
    remaining -= size;
    suffix.push(turn);
  }
  return suffix.reverse();
}

/**
 * On replacement, recover only original user/reply text and prior imports;
 * never replay tool calls, approvals, files or connection/handoff metadata.
 * event:N is the absolute position in this chat, independent of session ids.
 */
export function buildHistoryImport(input: {
  spoken: readonly SpokenTurn[];
  quick: readonly SpokenTurn[];
  importedIds: readonly string[];
  archive?: readonly { eventIndex: number; event: unknown }[];
  restoredText?: readonly SpokenTurn[];
}): SpokenTurn[] {
  const acked = new Set(input.importedIds);
  const recordings = new Map<string, Set<string>>();
  const archived = input.restoredText ?? input.archive?.flatMap(({ eventIndex, event }) =>
    historyEventTurns(event, eventIndex)
      .flatMap((turn, n) => {
        if (turn.id.startsWith("excerpt:")) return [];
        if (turn.id.startsWith("line:")) return [{ ...turn, id: `import:${eventIndex}:${turn.id}` }];
        if (!turn.id.startsWith("live:")) return [turn];
        // Before per-call ids, different voice calls restarted at live:...:0.
        const seen = recordings.get(turn.id) ?? new Set<string>();
        const key = `${turn.role}:${turn.text}`;
        if (seen.has(key)) return [];
        seen.add(key);
        recordings.set(turn.id, seen);
        return [seen.size === 1 ? turn : { ...turn, id: `import:${eventIndex}:voice:${n}` }];
      }),
  ) ?? [];
  const spoken = quickTurnsAsHistory(input.spoken);
  const represented = new Set(archived.map(({ id }) => id));
  const hasReceipt = ({ id }: SpokenTurn) => acked.has(id) || acked.has(`excerpt:${id}`);
  // Preserve legacy voice → quick order. Later recordings have a stable
  // per-call suffix and must follow, not precede, migrated quick messages.
  const staging = quickTurnsAsHistory([
    ...spoken.filter(turn => !turn.id.includes(":call:")),
    ...input.quick,
    ...spoken.filter(turn => turn.id.includes(":call:")),
  ]);
  // Apply the budget before filtering receipts so omitted older context
  // doesn't get injected backwards on later sends.
  if (!input.archive && !input.restoredText) return boundedSuffix(staging).filter(turn => !hasReceipt(turn));
  // A previous restore can include copies of the same quick, voice and
  // event:N rows. Prefer the first occurrence, not a global text match:
  // repeated real messages ("yes", "why?") are intentional.
  const earlier = staging.filter(turn => hasReceipt(turn) && !represented.has(turn.id));
  const pending = staging.filter(turn => !hasReceipt(turn));
  return boundedSuffix(quickTurnsAsHistory([...earlier, ...archived, ...pending]));
}
