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
    customAgentId: chat.customAgentId,
    durable: sql<boolean>`(${chat.eveSession} is not null or ${chat.pendingUserMessage} is not null)`,
    // Qualify the outer id explicitly. Drizzle drops column qualifiers from
    // single-table projections; a bare id here would refer to chat_event.id.
    tail: sql<number | null>`(select max(${chatEvent.eventIndex}) from ${chatEvent}
      where ${chatEvent.chatId} = ${chat}.id and ${chatEvent.eventIndex} >= 0)`,
  }).from(chat)
    .where(and(visibleHistory(userId, ids), cursor ? gt(chat.id, cursor) : undefined))
    .orderBy(asc(chat.id))
    .limit(HISTORY_PAGE_SIZE + 1);
  const chats = rows.slice(0, HISTORY_PAGE_SIZE).map(({ durable, tail, updatedAt, ...row }) => ({
    ...row,
    updatedAt: updatedAt.toISOString(),
    mode: durable || tail != null ? "durable" as const : "quick" as const,
    // Appends can advance the log between chat row updates.
    revision: `${updatedAt.getTime()}:${tail ?? -1}`,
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
    ), lines as (
      select owned.id, 0 as source, ${chatEvent.eventIndex} as position,
        case when ${chatEvent.event}->>'type' = 'delivery.consumed'
          then jsonb_build_object('type', 'delivery.consumed', 'data', jsonb_build_object(
            'history', ${chatEvent.event}->'data'->'history',
            'parts', jsonb_path_query_array(${chatEvent.event}, '$.data.parts[*] ? (@.type == "text")')
          ))
          else ${chatEvent.event} end as payload
      from owned join ${chatEvent} on ${chatEvent.chatId} = owned.id
      where ${chatEvent.eventIndex} >= 0 and (
        ${chatEvent.event}->>'type' = 'delivery.consumed' or
        (${chatEvent.event}->>'type' = 'content.completed'
          and ${chatEvent.event}->'data'->>'kind' = 'text')
      )
      union all
      select owned.id, 1, line.n::int, line.value from owned
        cross join lateral jsonb_array_elements(owned.spoken) with ordinality line(value, n)
      union all
      select owned.id, 2, line.n::int, line.value from owned
        cross join lateral jsonb_array_elements(owned.quick) with ordinality line(value, n)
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
