import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getChatMessageLengthError } from "@/lib/chat/limits";
import { createFallbackTitle } from "@/lib/chat/title";
import { db } from "@/lib/db/client";
import { isBuiltinSpecialistSlug } from "@/lib/builtin-specialists/catalog";

const id = z.string().trim().min(1).max(256);
export const prepareChatInput = z.object({
  requestId: id,
  chatId: id.nullish(),
  projectId: id.nullish(),
  builtinSpecialistKey: id.refine(isBuiltinSpecialistSlug).nullish(),
  kind: z.enum(["chat", "job"]).default("chat"),
  message: z.string().trim().refine(text => !getChatMessageLengthError(text)).optional(),
  session: z.object({
    sessionId: id,
    streamIndex: z.number().int().nonnegative(),
    inbox: z.string().optional(),
  }).nullish(),
});
type Preparation = z.infer<typeof prepareChatInput>;
type PreparedChat = {id: string; title: string; projectId: string | null};

/** One statement on Neon HTTP. A receipt conflict rolls back the entire write,
 * including a competing insert, so a lost response can't create a second chat.
 * Never advance a stored stream cursor independently of its saved transcript. */
export async function prepareChat(userId: string, input: Preparation): Promise<PreparedChat | null> {
  const message = input.message || null;
  const specialist = input.builtinSpecialistKey ?? null;
  const projectId = specialist ? null : input.projectId ?? null;
  const initial = input.session?.streamIndex === 0 ? input.session : null;
  const fingerprint = createHash("sha256").update(JSON.stringify([
    input.chatId ?? null, message, projectId, specialist, input.kind,
  ])).digest("hex");
  const ownedProject = sql`(${projectId}::text is null or exists
    (select 1 from project where id = ${projectId} and user_id = ${userId}))`;
  const session = initial ? sql`${JSON.stringify(initial)}::jsonb` : sql`null::jsonb`;
  // Another writer may have finished binding while this device was typing.
  // Don't let a stale cursor send into a second session for the same row.
  const sameWriter = input.session ? sql`(eve_session is null or
    eve_session->>'sessionId' = ${input.session.sessionId})` : sql`true`;
  const unbound = initial ? sql`not exists (
    select 1 from chat where eve_session->>'sessionId' = ${initial.sessionId}
      and id <> ${input.chatId ?? ""}
  )` : sql`true`;
  const write = input.chatId
    ? sql`update chat set
        eve_only = true, eve_session = coalesce(eve_session, ${session}),
        pending_user_message = ${message},
        pending_user_message_created_at = ${message ? sql`now()` : sql`null`},
        project_id = coalesce(project_id, ${projectId}),
        updated_at = now()
      where id = ${input.chatId} and user_id = ${userId} and ${ownedProject} and ${unbound} and ${sameWriter}
      returning id, title, project_id`
    : sql`insert into chat (id,user_id,title,kind,eve_only,eve_session,project_id,
        builtin_specialist_key,pending_user_message,pending_user_message_created_at)
      select ${randomUUID()},${userId},${createFallbackTitle(message ?? "")},
        ${input.kind},true,${session},${projectId},${specialist},${message},
        ${message ? sql`now()` : sql`null::timestamp`}
      where ${ownedProject} and ${unbound}
      returning id, title, project_id`;
  try {
    const result = await db.execute<PreparedChat>(sql`
      with prepared as (${write}), receipt as (
        insert into chat_preparation (user_id,request_id,chat_id,fingerprint)
        select ${userId},${input.requestId},id,${fingerprint} from prepared
        returning chat_id
      )
      select id,title,project_id as "projectId" from prepared join receipt on id = chat_id
    `);
    if (result.rows[0]) return result.rows[0];
    if (!initial) return null;
  } catch (error) {
    const pg = (error as { cause?: { code?: string; constraint?: string } }).cause;
    if (pg?.code !== "23505" || pg.constraint !== "chat_preparation_pkey") throw error;
  }
  const replay = await db.execute<PreparedChat>(sql`
    select c.id,c.title,c.project_id as "projectId"
    from chat_preparation p join chat c on c.id = p.chat_id and c.user_id = p.user_id
    where p.user_id = ${userId} and p.request_id = ${input.requestId}
      and p.fingerprint = ${fingerprint} and c.pending_user_message is not distinct from ${message}
      and ${sameWriter} and p.created_at > now() - interval '5 minutes'
  `);
  return replay.rows[0] ?? null;
}
