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

/**
 * A claim is a lease, not a destructive dequeue. A persisted delivery with
 * these history ids acknowledges it in the same statement as the event
 * (migration 0084). No interactive transaction is needed on neon-http.
 */
export async function claimChatHistory({
  chatId,
  sessionId,
  userId,
}: {
  chatId: string | null;
  sessionId?: string;
  userId: string;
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
    if (!row) return [];
    const now = Date.now();
    if (row.claim && row.claim.expiresAt > now &&
        (row.claim.sessionId === (sessionId ?? null) || row.claim.sessionId === null)) {
      throw new HistoryClaimBusy();
    }
    // onMessage has no session id on a cold create. Conversely a replacement
    // can already be bound by prepare while its context is still the old one.
    const restore = sessionId ? row.context !== sessionId : row.hasArchive || row.context !== null;
    if (!restore && !row.spoken.length && !row.quick.length) return [];
    const history = buildHistoryImport({
      ...row,
      archive: restore ? await recoveryArchive(row.id, userId) : undefined,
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
