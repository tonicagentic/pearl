import { sql } from "drizzle-orm";
import type { SidebarRevision } from "@/lib/chat/sidebar-cache";
import { db } from "@/lib/db/client";
import { feedActionCard, pearlAutomation } from "@/lib/db/schema";

const JOURNAL_LOOKBACK = 128;
const MISSING_JOURNAL_RETRY_MS = 30_000;
let retryJournalAt = 0;

function isMissingRelation(error: unknown): boolean {
  for (let depth = 0; depth < 5 && error && typeof error === "object"; depth += 1) {
    const pg = error as { code?: unknown; cause?: unknown };
    if (pg.code === "42P01") return true;
    error = pg.cause;
  }
  return false;
}

/**
 * One account-scoped check per poll. Only chat writes can change the cached
 * page; source changes for other entities are still useful as sync hints.
 * The two automation tables aren't in the journal. Read their exact current
 * membership for the cached page IDs so automation-only updates need no log read.
 */
export async function readSidebarRevision(
  userId: string,
  previous?: { readonly seq: string; readonly chatIds: readonly string[] },
): Promise<SidebarRevision | null> {
  if (performance.now() < retryJournalAt) return null;

  const ids = previous?.chatIds ?? [];
  const inPage = sql`(${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`;
  try {
    const { rows } = await db.execute<SidebarRevision>(sql`
      WITH head AS (
        SELECT coalesce(h.seq, 0) AS seq, coalesce(h.retained_from, 0) AS retained_from
        FROM (VALUES (${userId}::text)) AS viewer(user_id)
        LEFT JOIN public.desktop_sync_head h USING (user_id)
      )
      SELECT seq::text AS seq,
        ${previous ? sql`CASE
          WHEN seq < ${previous.seq}::bigint OR retained_from > ${previous.seq}::bigint THEN true
          WHEN seq = ${previous.seq}::bigint THEN false
          WHEN seq - ${previous.seq}::bigint > ${JOURNAL_LOOKBACK} THEN true
          ELSE EXISTS (
            SELECT 1 FROM public.desktop_sync_change c
            WHERE c.user_id = ${userId} AND c.seq > ${previous.seq}::bigint
              AND c.seq <= head.seq AND c.kind = 'chat'
          )
        END` : sql`true`} AS "chatChanged",
        ${ids.length ? sql`ARRAY(
          SELECT ${pearlAutomation.lastChatId} FROM ${pearlAutomation}
          WHERE ${pearlAutomation.userId} = ${userId} AND ${pearlAutomation.lastChatId} IN ${inPage}
          UNION
          SELECT ${feedActionCard.chatId} FROM ${feedActionCard}
          WHERE ${feedActionCard.userId} = ${userId} AND ${feedActionCard.source} = 'automation'
            AND ${feedActionCard.chatId} IN ${inPage}
        )` : sql`ARRAY[]::text[]`} AS "automationChatIds"
      FROM head
    `);
    return rows[0] ?? null;
  } catch (error) {
    if (!isMissingRelation(error)) throw error;
    retryJournalAt = performance.now() + MISSING_JOURNAL_RETRY_MS;
    return null;
  }
}
