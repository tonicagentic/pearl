import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { detectPrivateClasses } from "@/lib/privacy/redact";
import { chatRecallQuery } from "./chat-recall-query.ts";

type RecallChat = { chatId: string; projectId: string | null };
type ChatEvidence = {
  chatId: string;
  title: string;
  text: string;
  role: string;
  date: string;
};

type ChatSearch = {
  userId: string;
  sessionId?: string;
  chatId?: string;
  projectId: string | null;
  query: string;
  limit?: number;
  since?: Date;
  excludedChatIds?: readonly string[];
};

// Both supplied identifiers must match the same stored conversation. An
// unbound, stale, or ambiguous session must not fall back to personal history.
function currentChat(userId: string, sessionId?: string, chatId?: string) {
  return sql`
    select c.id as "chatId", c.project_id as "projectId"
    from pearl_recall_chats c
    where c.user_id = ${userId}
      ${chatId === undefined ? sql`` : sql`and c.id = ${chatId}`}
      ${sessionId === undefined ? sql`` : sql`and c.session_id = ${sessionId}`}
  `;
}

export async function resolveRecallChat(userId: string, sessionId: string, chatId?: string): Promise<RecallChat | null> {
  if (!userId.trim() || !sessionId.trim()) return null;
  // On the first delivery the app may not yet have bound the new session.
  // Only accept an owned, eligible, unbound chat if no other binding exists.
  const { rows } = await db.execute<RecallChat>(chatId ? sql`
    select c.id as "chatId", c.project_id as "projectId"
    from pearl_recall_chats c
    where c.user_id = ${userId} and c.id = ${chatId}
      and (c.session_id = ${sessionId} or (c.session_id is null and not exists (
        select 1 from chat where eve_session->>'sessionId' = ${sessionId}
      )))` : currentChat(userId, sessionId));
  return rows[0] ?? null;
}

export async function searchChatEvidence(input: ChatSearch): Promise<ChatEvidence[]> {
  const { userId, sessionId, chatId, projectId, since, excludedChatIds } = input;
  const query = chatRecallQuery(input.query);
  const limit = Math.min(20, Math.floor(input.limit ?? 5));
  if (!query || !userId.trim() || !(limit > 0) || (!sessionId && !chatId)
    || (sessionId !== undefined && !sessionId.trim()) || (chatId !== undefined && !chatId.trim())
    || (since && !Number.isFinite(since.getTime()))) return [];

  if (detectPrivateClasses(input.query).length) return [];
  const { terms, range, entity } = query;
  const minHits = entity ? Math.min(2, terms.length) : Math.min(3, Math.ceil(terms.length * 0.6));
  const hits = terms.length === 1 ? sql`1` : sql`(
    select count(*) from unnest(tsvector_to_array(d.document)) word
    where word in (${sql.join(terms.map(term => sql`${term}`), sql`, `)})
  )`;
  // Bind the current chat again in this statement: a reassignment, hide or
  // delete after resolveRecallChat must not authorize a stale project scope.
  // The legacy quick path may have only an app-owned chat id, no eve session.
  const { rows } = await db.execute<ChatEvidence>(sql`
    with active as (${currentChat(userId, sessionId, chatId)}),
    q as (
      select to_tsquery('simple', ${terms.join(" | ")}) as any_term,
        phraseto_tsquery('simple', ${terms.join(" ")}) as phrase
    ),
    matches as materialized (
      select d.chat_id, d.event_index, d.ordinal, d.role, d.occurred_at,
        ${hits} as hits,
        (d.document @@ q.phrase)::int * 2 + ts_rank_cd(d.document, q.any_term, 32)
          + case when d.role = 'user' then 0.35 else 0 end as score
      from active a
      join pearl_recall_chats c on c.user_id = ${userId} and c.id <> a."chatId"
        and c.project_id is not distinct from a."projectId"
      join pearl_recall_index d on d.chat_id = c.id
      cross join q
      where a."projectId" is not distinct from ${projectId}::text
        and d.document @@ q.any_term
        ${entity ? sql`and d.document @@ plainto_tsquery('simple', ${entity})` : sql``}
        ${since ? sql`and d.occurred_at > ${since.toISOString()}::timestamp` : sql``}
        ${range ? sql`and d.occurred_at >= ${range.start.toISOString()}::timestamp
          and d.occurred_at < ${range.end.toISOString()}::timestamp` : sql``}
        ${excludedChatIds?.length ? sql`and not exists (
          select 1 from jsonb_array_elements_text(${JSON.stringify(excludedChatIds)}::jsonb) excluded(id)
            where excluded.id = c.id
        )` : sql``}
    ),
    best as materialized (
      select * from matches where hits >= ${minHits}
      order by hits desc, score desc, occurred_at desc, chat_id, event_index, ordinal
      limit ${limit * 4}
    )
    select b.chat_id as "chatId", coalesce(left(pearl_recall_safe(c.title), 100), 'Chat') as title,
      left(ts_headline('simple', l.body, q.any_term,
        'StartSel="", StopSel="", MinWords=18, MaxWords=65, MaxFragments=1'), 560) as text,
      b.role, to_char(b.occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as date
    from best b join chat c on c.id = b.chat_id
    cross join lateral (
      select body from pearl_recall_lines
      where chat_id = b.chat_id and event_index = b.event_index and ordinal = b.ordinal
      limit 1
    ) l
    cross join q
    where l.body is not null
    order by b.hits desc, b.score desc, b.occurred_at desc, b.chat_id, b.event_index, b.ordinal
  `);

  // Old voice/quick transcripts also appear as imported history in eve.
  const seen = new Set<string>();
  return rows.filter(row => {
    const key = row.text.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, limit);
}
