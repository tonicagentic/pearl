import { and, desc, eq, gte, sql } from "drizzle-orm";
import { buildHistoryImport, HISTORY_IMPORT_BYTES } from "@/lib/chat/history-import";
import type { SpokenTurn } from "@/lib/chat/spoken-turns";
import { db } from "@/lib/db/client";
import { chat, chatEvent } from "@/lib/db/schema";

const CLAIM_MS = 60_000;

export class HistoryClaimBusy extends Error {
  constructor() {
    super("This conversation is still importing history. Retry after the previous send settles.");
  }
}

async function recoveryArchive(chatId: string, userId: string) {
  // Project visible content only. Walk backward until the byte budget is
  // filled; arbitrary tool output and streamed deltas never enter the import.
  const archive: { eventIndex: number; event: unknown }[] = [];
  let bytes = 0;
  let before: number | undefined;
  do {
    const rows = await db.select({
      eventIndex: chatEvent.eventIndex,
      event: sql<unknown>`case when ${chatEvent.event}->>'type' = 'delivery.consumed'
        then jsonb_build_object('type', 'delivery.consumed', 'data', jsonb_build_object(
          'history', ${chatEvent.event} #> '{data,history}',
          'parts', jsonb_path_query_array(${chatEvent.event}, '$.data.parts[*] ? (@.type == "text")')
        )) else ${chatEvent.event} end`,
    }).from(chatEvent)
      .innerJoin(chat, eq(chat.id, chatEvent.chatId))
      .where(and(
        eq(chat.id, chatId), eq(chat.userId, userId), gte(chatEvent.eventIndex, 0),
        before == null ? undefined : sql`${chatEvent.eventIndex} < ${before}`,
        sql`(${chatEvent.event}->>'type' = 'delivery.consumed' or
          (${chatEvent.event}->>'type' = 'content.completed'
            and ${chatEvent.event} #>> '{data,kind}' = 'text'
            and coalesce(${chatEvent.event} #>> '{data,phase}', 'reply') = 'reply'))`,
      )).orderBy(desc(chatEvent.eventIndex)).limit(64);
    for (const row of rows) {
      archive.push(row);
      bytes += Buffer.byteLength(JSON.stringify(row.event));
    }
    if (rows.length < 64) break;
    before = rows.at(-1)!.eventIndex;
  } while (bytes < HISTORY_IMPORT_BYTES);
  return archive.reverse();
}

async function recoveryArchiveText(chatId: string, userId: string, sessionId: string) {
  const { rows } = await db.execute<SpokenTurn>(sql`
    with owned as (
      select id, coalesce((eve_session->>'_archiveStart')::int, 0) as boundary from chat
      where id = ${chatId} and user_id = ${userId} and eve_session->>'sessionId' = ${sessionId}
    ), legacy as (
      select e.event_index, e.event, e.created_at
      from owned c join chat_event e on e.chat_id = c.id
      where e.event_index >= 0 and e.event_index < c.boundary
        and (e.event->>'type' = 'delivery.consumed' or (e.event->>'type' = 'content.completed'
          and e.event #>> '{data,kind}' = 'text' and coalesce(e.event #>> '{data,phase}', 'reply') = 'reply'
          and e.event #>> '{data,interrupted}' is distinct from 'true'))
        and not exists (select 1 from chat_archive_fact f
          where f.chat_id = c.id and f.legacy_index = e.event_index)
      order by e.event_index desc limit 512
    ), candidates as (
      select coalesce('event:' || v.legacy_index::text, v.source_key) as id,
        v.fact->>'role' as role, v.fact->>'text' as text, v.occurred_at, v.sequence as ordinal
      from owned c join chat_archive_display v on c.id = v.chat_id
      where v.session_id is distinct from ${sessionId}
        and v.fact->>'kind' = 'message'
        and v.source_key not like 'spoken:%' and v.source_key not like 'quick:%'
      union all
      select 'event:' || event_index::text,
        case when event->>'type' = 'delivery.consumed' then 'user' else 'assistant' end,
        case when event->>'type' = 'delivery.consumed' then (
          select string_agg(p.value->>'text', chr(10) order by p.n)
          from jsonb_array_elements(case when jsonb_typeof(event #> '{data,parts}') = 'array'
            then event #> '{data,parts}' else '[]'::jsonb end) with ordinality as p(value, n)
          where coalesce(p.value->>'kind', p.value->>'type') = 'text'
            and p.value->>'text' !~* '^\\s*\\[(mobile-attachment:|attached pdf:|attached text file:|pasted text\\])'
        ) else coalesce(event #>> '{data,value}', event #>> '{data,fallbackText}') end,
        created_at, event_index
      from legacy
    )
    select id, role, text from candidates where length(trim(text)) > 0
    order by occurred_at desc, ordinal desc
    limit 512
  `);
  return rows.reverse();
}

/**
 * A claim is a lease, not a destructive dequeue. A persisted delivery with
 * these history ids acknowledges it in the same statement as the event
 * (migration 0084). No interactive transaction is needed on neon-http.
 */
export async function claimChatHistory({
  chatId,
  sessionId,
  userId,
  serverBound = false,
  restoreServerArchive = false,
}: {
  chatId: string | null;
  sessionId?: string;
  userId: string;
  serverBound?: boolean;
  restoreServerArchive?: boolean;
}): Promise<SpokenTurn[]> {
  if (!chatId && !sessionId) return [];
  const owner = and(
    eq(chat.userId, userId),
    chatId ? eq(chat.id, chatId) : undefined,
    // A supplied marker must agree with the bound writer. Never fall back
    // from a foreign or stale marker to another conversation's history.
    sessionId ? sql`${chat.eveSession}->>'sessionId' = ${sessionId}` : undefined,
  );
  for (let attempt = 0; attempt < 3; attempt++) {
    const [row] = await db.select({
      id: chat.id,
      context: chat.historySessionId,
      hasArchive: sessionId ? sql<boolean>`false` : sql<boolean>`exists (
        select 1 from ${chatEvent} e where e.chat_id = ${chat}.id and e.event_index >= 0
      )`,
      claim: chat.historyClaim,
      importedIds: chat.historyImportedIds,
      spoken: chat.spokenTurns,
      quick: chat.quickTurns,
      version: sql<string>`xmin::text`,
    }).from(chat).where(owner).limit(1);
    if (!row) {
      if (serverBound) throw new Error("This conversation moved or was removed before sending.");
      return [];
    }
    const now = Date.now();
    if (row.claim && row.claim.expiresAt > now &&
        (row.claim.sessionId === (sessionId ?? null) || row.claim.sessionId === null)) {
      throw new HistoryClaimBusy();
    }
    // onMessage has no session id on a cold create. Conversely a replacement
    // can already be bound by prepare while its context is still the old one.
    const restore = sessionId ? row.context !== sessionId : row.hasArchive || row.context !== null;
    if (!restore && !row.spoken.length && !row.quick.length) return [];
    const restoredText = restore && restoreServerArchive && sessionId
      ? await recoveryArchiveText(row.id, userId, sessionId)
      : [];
    const history = buildHistoryImport({
      ...row,
      restoredText: restoredText.length ? restoredText : undefined,
      archive: restore && !restoredText.length ? await recoveryArchive(row.id, userId) : undefined,
    });
    if (history.length === 0) return [];
    const [claimed] = await db.update(chat).set({
      eveOnly: true,
      historyClaim: sql`jsonb_build_object(
        'sessionId', ${sessionId ?? null}::text,
        'expiresAt', ${now + CLAIM_MS}::bigint,
        'ids', ${JSON.stringify(history.map(({ id }) => id))}::jsonb,
        'afterIndex', coalesce((select max(event_index) from ${chatEvent}
          where chat_id = ${row.id} and event_index >= 0), -1)
      )`,
    }).where(and(
      owner, eq(chat.id, row.id), sql`xmin::text = ${row.version}`,
      sql`(${chat.historyClaim} is null
        or (${chat.historyClaim}->>'expiresAt')::bigint <= ${now}
        or (${chat.historyClaim}->>'sessionId' is not null
          and ${chat.historyClaim}->>'sessionId' is distinct from ${sessionId ?? null}::text))`,
    )).returning({ id: chat.id });
    if (claimed) return history;
  }
  throw new HistoryClaimBusy();
}
