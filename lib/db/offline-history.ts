import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import {
  displayTurns,
  historyEventTurns,
  HISTORY_PAGE_SIZE,
  type HistoryCursor,
  type HistoryPage,
  type TranscriptPage,
} from "@/lib/chat/offline-history";
import { db } from "./client";
import { chat, chatEvent } from "./schema";

function visibleHistory(userId: string, ids?: string[]) {
  return and(
    eq(chat.userId, userId),
    eq(chat.automationHidden, false),
    ids && inArray(chat.id, ids),
  );
}

/** Walk immutable IDs: renaming or moving a chat must not skip it during sync. */
export async function historyPage(
  userId: string,
  cursor: string | null,
  ids?: string[],
): Promise<HistoryPage> {
  const rows = await db.select({
    id: chat.id,
    title: chat.title,
    updatedAt: chat.updatedAt,
    projectId: chat.projectId,
    builtinSpecialistKey: chat.builtinSpecialistKey,
    workMode: chat.workMode,
    customAgentId: chat.customAgentId,
    kind: chat.kind,
    // Qualify the outer id explicitly. Drizzle drops column qualifiers from
    // single-table projections; a bare id here would refer to chat_event.id.
    tail: sql<number | null>`(select max(${chatEvent.eventIndex}) from ${chatEvent}
      where ${chatEvent.chatId} = ${chat}.id and ${chatEvent.eventIndex} >= 0)`,
  }).from(chat)
    .where(and(visibleHistory(userId, ids), cursor ? gt(chat.id, cursor) : undefined))
    .orderBy(asc(chat.id))
    .limit(HISTORY_PAGE_SIZE + 1);
  const chats = rows.slice(0, HISTORY_PAGE_SIZE).map(({ kind, tail, updatedAt, ...row }) => ({
    ...row,
    updatedAt: updatedAt.toISOString(),
    mode: kind === "job" ? "durable" as const : "quick" as const,
    // Appends can advance the log between chat row updates.
    revision: `${kind}:${updatedAt.getTime()}:${tail ?? -1}`,
  }));
  return { chats, nextCursor: rows.length > chats.length ? chats.at(-1)!.id : null };
}

const PAGE_LINES = 128;

/** Page across the whole log, not the session hydrate window. Negative indices
 * are presence mirrors. Voice/quick arrays follow the log, as on the live UI. */
export async function transcriptPage(
  userId: string,
  ids: string[],
  after: HistoryCursor | null,
): Promise<TranscriptPage> {
  const result = await db.execute<HistoryCursor & { payload: unknown }>(sql`
    with owned as (
      select ${chat.id}, ${chat.spokenTurns} as spoken, ${chat.quickTurns} as quick
      from ${chat} where ${visibleHistory(userId, ids)}
    ), imports as (
      -- Dedup before paging, not within a page. Recovered event:N entries
      -- already have a readable original at absolute transcript position N.
      select e.chat_id, e.event_index, h.value, h.n,
        row_number() over (partition by e.chat_id, h.value->>'id', h.value->>'role', h.value->>'text'
          order by e.event_index, h.n) as occurrence
      from owned join ${chatEvent} e on e.chat_id = owned.id
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(e.event #> '{data,history}') = 'array'
          then e.event #> '{data,history}' else '[]'::jsonb end
      ) with ordinality h(value, n)
      where e.event_index >= 0 and e.event->>'type' = 'delivery.consumed'
        and coalesce(h.value->>'id', '') !~ '^(event:[0-9]+$|import:[0-9]+:|excerpt:)'
    ), first_imports as (
      select chat_id, event_index, jsonb_agg(value order by n) as history
      from imports where occurrence = 1 or value->>'id' is null
      group by chat_id, event_index
    ), lines as (
      select owned.id, 0 as source, ${chatEvent.eventIndex} as position,
        case when ${chatEvent.event}->>'type' = 'delivery.consumed'
          then jsonb_build_object('type', 'delivery.consumed', 'data', jsonb_build_object(
            'history', first_imports.history,
            'parts', jsonb_path_query_array(${chatEvent.event}, '$.data.parts[*] ? (@.type == "text")')
          ))
          else ${chatEvent.event} end as payload
      from owned join ${chatEvent} on ${chatEvent.chatId} = owned.id
      left join first_imports using (chat_id, event_index)
      where ${chatEvent.eventIndex} >= 0 and (
        ${chatEvent.event}->>'type' = 'delivery.consumed' or
        (${chatEvent.event}->>'type' = 'content.completed'
          and ${chatEvent.event}->'data'->>'kind' = 'text')
      )
      union all
      select owned.id, 1, line.n::int, line.value from owned
        cross join lateral jsonb_array_elements(owned.spoken) with ordinality line(value, n)
        where not exists (select 1 from imports i where i.chat_id = owned.id and i.value->>'id' = line.value->>'id')
      union all
      select owned.id, 2, line.n::int, line.value from owned
        cross join lateral jsonb_array_elements(owned.quick) with ordinality line(value, n)
        where not exists (select 1 from imports i where i.chat_id = owned.id and i.value->>'id' = line.value->>'id')
    )
    select * from lines
    ${after ? sql`where (id, source, position) > (${after.id}, ${after.source}, ${after.position})` : sql``}
    order by id, source, position limit ${PAGE_LINES + 1}
  `);
  const chunks: TranscriptPage["chunks"] = [];
  let cursor: HistoryCursor | null = null;
  let bytes = 0;
  for (const { id, source, position, payload } of result.rows) {
    const turns = source === 0 ? historyEventTurns(payload, position) : displayTurns([payload]);
    bytes += Buffer.byteLength(JSON.stringify(turns));
    if (cursor && (bytes > 2_000_000 || chunks.length === PAGE_LINES)) {
      return { chunks, nextCursor: cursor };
    }
    chunks.push({ id, turns });
    cursor = { id, source, position };
  }
  return { chunks, nextCursor: null };
}
