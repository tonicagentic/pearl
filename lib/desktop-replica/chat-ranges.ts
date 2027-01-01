import { sql } from "drizzle-orm";
import type { SessionStreamEvent } from "eve/client";

import { useChatArchiveReads, type ArchiveEntry } from "@/lib/chat/archive";
import { historyEventTurns } from "@/lib/chat/offline-history";
import { mergeTranscript } from "@/lib/chat/transcript";
import { db } from "@/lib/db/client";
import { record, type DesktopRecord } from "./source";

// Keep in sync with 0118_desktop_chat_ranges.sql. A range never moves when the
// head grows. Its source revision is independent of every other chat range.
export const desktopEventRangeSize = 256;
const archiveRangeSize = BigInt(64);
const recordBudget = 1_500_000;
const transcriptBudget = 175_000;
export const serializedBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

export function boundedTurns<T extends { text: string }>(turns: readonly T[]): T[] {
  const kept: T[] = [];
  let bytes = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i]!;
    const value = turn.text.length > 20_000 ? { ...turn, text: turn.text.slice(0, 20_000) + "…" } : turn;
    bytes += serializedBytes(value);
    if (bytes > transcriptBudget) break;
    kept.push(value);
  }
  return kept.reverse();
}

export function boundedArchiveEntry<T extends ArchiveEntry>(entry: T): T {
  return entry.fact.kind === "message" && serializedBytes(entry) > transcriptBudget
    ? { ...entry, fact: { ...entry.fact, text: entry.fact.text.slice(0, 20_000) + "…",
      references: entry.fact.references.slice(0, 32) } }
    : entry;
}

export function archiveSearchText(entries: readonly ArchiveEntry[]) {
  return entries.map(({ fact, outcome }) => {
    if (fact.kind === "message") return [fact.text, ...fact.references.map(reference => reference.name)].join("\n");
    return [fact.kind === "tool" ? fact.label : "Approval", outcome].filter(Boolean).join(" ");
  }).join("\n");
}

function rangeKey(key: string) {
  const colon = key.lastIndexOf(":");
  const start = key.slice(colon + 1);
  return colon > 0 && /^(0|[1-9]\d{0,18})$/.test(start) ? { chatId: key.slice(0, colon), start } : null;
}

export async function readDesktopEventRange(userId: string, key: string): Promise<DesktopRecord[]> {
  const range = rangeKey(key);
  if (!range) return [];
  const { chatId } = range;
  const start = Number(range.start);
  if (start % desktopEventRangeSize || start > 2_147_483_647) return [];
  const before = start + desktopEventRangeSize;
  const { rows } = await db.execute<{
    event: SessionStreamEvent; eventIndex: number; occurredAt: string; projectId: string | null; title: string;
  }>(sql`
    SELECT e.event_index AS "eventIndex", c.project_id AS "projectId", c.title,
      coalesce(e.event#>>'{meta,at}', to_char(e.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) AS "occurredAt",
      -- Return only inputs to the existing display projection, never raw
      -- tool arguments/results, session metadata or hidden reasoning.
      jsonb_build_object('type', e.event->'type', 'data', CASE e.event->>'type'
        WHEN 'delivery.consumed' THEN jsonb_build_object('history', (
          SELECT jsonb_agg(jsonb_build_object('id', h.value->'id', 'role', h.value->'role',
            'text', h.value->'text') ORDER BY h.n)
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.event#>'{data,history}') = 'array'
            THEN e.event#>'{data,history}' ELSE '[]'::jsonb END) WITH ORDINALITY AS h(value,n)
        ), 'parts', (
          SELECT jsonb_agg(jsonb_build_object('kind', p.value->'kind', 'type', p.value->'type',
            'text', p.value->'text') ORDER BY p.n)
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.event#>'{data,parts}') = 'array'
            THEN e.event#>'{data,parts}' ELSE '[]'::jsonb END) WITH ORDINALITY AS p(value,n)
          WHERE p.value->>'kind' = 'text' OR p.value->>'type' = 'text'
        ))
        WHEN 'content.completed' THEN jsonb_strip_nulls(jsonb_build_object('kind', e.event#>'{data,kind}',
          'phase', e.event#>'{data,phase}', 'value', e.event#>'{data,value}',
          'fallbackText', e.event#>'{data,fallbackText}'))
      END) AS event
    FROM chat c JOIN chat_event e ON e.chat_id = c.id
    WHERE c.id = ${chatId} AND c.user_id = ${userId} AND NOT c.automation_hidden
      AND e.event_index >= ${start} AND e.event_index < ${before}::bigint
      AND (e.event->>'type' = 'delivery.consumed' OR (
        e.event->>'type' = 'content.completed' AND e.event#>>'{data,kind}' = 'text'
        AND (e.event#>>'{data,phase}' = 'reply' OR NOT ((e.event->'data') ? 'phase'))))
    ORDER BY e.event_index
  `);
  const first = rows[0];
  if (!first) return [];
  const turns = mergeTranscript(rows.flatMap(({ event, eventIndex, occurredAt }) =>
    historyEventTurns(event, eventIndex).map(turn => ({ ...turn, eventIndex, occurredAt }))));
  if (!turns.length) return [];
  const payload = {
    chatId, projectId: first.projectId, title: first.title,
    events: [], turns, nextBeforeIndex: start, hasOlder: start > 0,
  };
  const id = `${chatId}:range:${before}`;
  const exact = record("chat-events", id, payload, first.title, turns.map(turn => turn.text).join("\n"));
  if (serializedBytes(exact) <= recordBudget) return [exact];
  const bounded = boundedTurns(turns);
  return [record("chat-events", id, { ...payload, turns: bounded },
    first.title, bounded.map(turn => turn.text).join("\n"), undefined, "onlineOnly")];
}

type PositionedArchiveEntry = ArchiveEntry & {
  sequence: number; sessionId: string | null; line: number | null; slot: number | null;
};

/** Storage order is not display order: backdated repairs may have high sequences. */
export async function readDesktopArchiveRange(userId: string, key: string): Promise<DesktopRecord[]> {
  const range = rangeKey(key);
  if (!range || !useChatArchiveReads()) return [];
  const start = BigInt(range.start);
  const sequenceMax = BigInt("9223372036854775807");
  if (start % archiveRangeSize !== BigInt(0) || start > sequenceMax) return [];
  const last = start + archiveRangeSize - BigInt(1);
  const { chatId } = range;
  const { rows } = await db.execute<PositionedArchiveEntry & { projectId: string | null; title: string }>(sql`
    SELECT v.sequence::float8 AS sequence, v.source_key AS id, v.session_id AS "sessionId",
      v.line, v.slot, v.legacy_index AS "legacyIndex", v.occurred_at AS "occurredAt",
      v.turn_id AS "turnId", v.fact, v.outcome, c.project_id AS "projectId", c.title
    FROM chat c JOIN chat_archive_display v ON v.chat_id = c.id
    WHERE c.id = ${chatId} AND c.user_id = ${userId} AND NOT c.automation_hidden
      AND v.sequence BETWEEN ${range.start}::bigint AND ${(last < sequenceMax ? last : sequenceMax).toString()}::bigint
    ORDER BY v.occurred_at, v.sequence
  `);
  const first = rows[0];
  if (!first) return [];
  const entries = [];
  let bytes = 0;
  let truncated = false;
  for (const { projectId: _project, title: _title, ...row } of rows.reverse()) {
    const entry = boundedArchiveEntry(row);
    truncated ||= entry !== row;
    bytes += serializedBytes(entry);
    if (bytes > 550_000) {
      truncated = true;
      break;
    }
    entries.push(entry);
  }
  entries.reverse();
  return [record("chat-archive", `${chatId}:range:${range.start}`,
    { chatId, projectId: first.projectId, title: first.title, entries }, first.title,
    archiveSearchText(entries), undefined, truncated ? "onlineOnly" : undefined)];
}
