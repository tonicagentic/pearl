import { SessionStrandedError, type ChannelSource, type MessageContent } from "eve/channels";
import type { SessionSendOptions } from "eve/sessions";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";

/** Custom-channel entry point for sends that have no observing client. */
export async function sendBoundScheduledTurn(
  source: ChannelSource, chatId: string, userId: string, message: MessageContent, options: SessionSendOptions,
) {
  if (options.auth?.principalType !== "user" || options.auth.principalId !== userId) {
    throw new Error("Cannot bind a scheduled turn without its owner.");
  }
  const { rows } = await db.execute<{ sessionId: string | null }>(sql`
    select eve_session->>'sessionId' as "sessionId" from chat where id = ${chatId} and user_id = ${userId}
  `);
  if (!rows.length) throw new Error("Scheduled conversation is unavailable.");
  const create = { auth: options.auth, title: options.title };
  let prewarmed;
  try {
    prewarmed = await source.create(create);
  } catch (error) {
    if (!SessionStrandedError.is(error)) throw error;
    await source.end({ reason: "Replace stranded scheduled session" });
    prewarmed = await source.create(create);
  }
  const { session } = prewarmed;
  const bound = await db.execute(sql`
    with owned as (
      update chat set eve_session = case when eve_session->>'sessionId' = ${session.id}
        then eve_session else jsonb_build_object('sessionId', ${session.id}::text, 'streamIndex', 0) end
      where id = ${chatId} and user_id = ${userId}
        and (eve_session->>'sessionId' = ${session.id} or
          eve_session->>'sessionId' is not distinct from ${rows[0]!.sessionId}::text)
      returning id
    )
    insert into chat_archive_session(session_id, chat_id) select ${session.id}, id from owned
    on conflict (session_id) do update set due_at = least(chat_archive_session.due_at, now())
    where chat_archive_session.chat_id = excluded.chat_id
    returning chat_id
  `);
  if (!bound.rows.length) throw new Error("Scheduled conversation changed before delivery.");
  // Addressed create, fixed-ID send: the latter cannot create a new writer
  // behind Pearl's back between registering the archive job and admission.
  return session.send(message, options);
}
