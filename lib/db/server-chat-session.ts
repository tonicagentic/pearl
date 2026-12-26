import { sql } from "drizzle-orm";
import { db, isDatabaseConfigured } from "@/lib/db/client";

export async function findServerChatSession(sessionId: string, includePrior: boolean) {
  if (!isDatabaseConfigured()) return null;
  const { rows } = await db.execute<{
    chatId: string;
    userId: string;
    current: boolean;
    serverBound: boolean;
  }>(sql`
    select id as "chatId", user_id as "userId", true as "current",
      coalesce(eve_session->'_pearlServerBound' = 'true'::jsonb, false) as "serverBound"
    from chat where eve_session->>'sessionId' = ${sessionId}
      and eve_session->'_pearlServerBound' = 'true'::jsonb
    ${includePrior ? sql`union all
      select c.id, c.user_id, coalesce(c.eve_session->>'sessionId' = ${sessionId}, false), false
      from chat_archive_session a join chat c on c.id = a.chat_id
      where a.session_id = ${sessionId}` : sql``}
    order by "serverBound" desc
    limit 1
  `);
  return rows[0] ?? null;
}
