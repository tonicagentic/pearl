import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getChatMessageLengthError } from "@/lib/chat/limits";
import { createFallbackTitle } from "@/lib/chat/title";
import { db } from "@/lib/db/client";
import { chatSessionInput, chatWriteGuard, isSessionInUse } from "@/lib/db/chat-write";
import { isBuiltinSpecialistSlug } from "@/lib/builtin-specialists/catalog";
import { isWorkMode, normalizeWorkMode, type WorkMode } from "@/lib/work-mode";
import { codeWorkspaceInput, ProjectCodeError, type CodeManifest } from "@/lib/coder/project-code-model";

const id = z.string().trim().min(1).max(256);
export const prepareChatInput = chatWriteGuard.extend({
  requestId: id,
  chatId: id.nullish(),
  projectId: id.nullish(),
  builtinSpecialistKey: id.refine(isBuiltinSpecialistSlug).nullish(),
  workMode: z.custom<WorkMode>(isWorkMode).optional(),
  kind: z.enum(["chat", "job"]).default("chat"),
  message: z.string().trim().refine(text => !getChatMessageLengthError(text)).optional(),
  session: chatSessionInput.nullish(),
  codeWorkspace: codeWorkspaceInput.optional(),
}).refine(input => !input.codeWorkspace ||
  (input.projectId && input.workMode === "coder" && input.kind === "chat"),
"A Code workspace requires a project and a private Code chat.");
type Preparation = z.infer<typeof prepareChatInput>;
type PreparedChat = { id: string; title: string; projectId: string | null; workMode: WorkMode };

/** One statement on Neon HTTP. A receipt conflict rolls back the entire write,
 * including a competing insert, so a lost response can't create a second chat.
 * Never advance a stored stream cursor independently of its saved transcript. */
export async function prepareChat(userId: string, input: Preparation, signal?: AbortSignal): Promise<PreparedChat | null> {
  const message = input.message || null;
  const specialist = input.builtinSpecialistKey ?? null;
  const projectId = input.projectId ?? null;
  // Only creation seeds the mode. An existing writer may have a stale pin;
  // only an explicit PATCH can change it, even on a preparation retry.
  const defaultMode = normalizeWorkMode(specialist);
  const workMode = input.workMode ?? defaultMode;
  const initial = input.session?.streamIndex === 0 ? input.session : null;
  const { expectedNextIndex, expectedSessionId } = input;
  const guarded = expectedSessionId !== undefined && expectedNextIndex !== undefined;
  if (!input.chatId && (expectedSessionId != null || (expectedNextIndex ?? 0) !== 0
    || (input.session && !initial))) return null;
  const fingerprint = createHash("sha256").update(JSON.stringify([
    input.chatId ?? null, message, projectId, specialist, input.kind,
    // Preserve legacy request receipts when the effective default is unchanged.
    ...(!input.chatId && workMode !== defaultMode ? [workMode] : []),
    ...(expectedSessionId !== undefined || expectedNextIndex !== undefined
      ? [{ expectedSessionId, expectedNextIndex, sessionId: input.session?.sessionId }] : []),
    ...(input.codeWorkspace ? [input.codeWorkspace] : []),
  ])).digest("hex");
  const ownedProject = sql`(${projectId}::text is null or exists
    (select 1 from project where id = ${projectId} and user_id = ${userId}))`;
  const session = initial ? sql`${JSON.stringify(initial)}::jsonb` : sql`null::jsonb`;
  // UPDATE rechecks its predicates on a concurrent version of the row. The
  // volatile tail lookup sees that version's events too. A same-session
  // preparation never writes the caller's cursor over committed progress.
  const expectedWriter = expectedSessionId === undefined ? sql`true`
    : sql`eve_session->>'sessionId' is not distinct from ${expectedSessionId}::text`;
  const expectedTail = expectedNextIndex === undefined ? sql`true`
    : sql`pearl_chat_next_index(id) = ${expectedNextIndex}`;
  const sameWriter = sql`eve_session->>'sessionId' is not distinct from
    ${input.session?.sessionId ?? expectedSessionId ?? null}::text`;
  const canBind = !initial ? sql`false` : guarded ? sql`true`
    : sql`(eve_session is null and pearl_chat_next_index(id) = 0)`;
  const replay = async () => (await db.execute<PreparedChat>(sql`
    select c.id,c.title,c.project_id as "projectId",c.work_mode as "workMode"
    from chat_preparation p join chat c on c.id = p.chat_id and c.user_id = p.user_id
    where p.user_id = ${userId} and p.request_id = ${input.requestId}
      and p.fingerprint = ${fingerprint} and c.pending_user_message is not distinct from ${message}
      and ${sameWriter} and ${expectedTail} and p.created_at > now() - interval '5 minutes'
  `)).rows[0] ?? null;
  let manifest: CodeManifest | null = null;
  if (input.codeWorkspace && projectId) {
    // Replay before resolving mutable default branches or calling GitHub.
    const previous = await replay();
    if (previous) return previous;
    const { getChatCodeWorkspace, validateCodeManifest } = await import("@/lib/db/project-code");
    const existing = input.chatId ? await getChatCodeWorkspace(userId, input.chatId) : null;
    if (input.chatId && (!existing || existing.kind !== "chat" || existing.workMode !== "coder" ||
      (existing.projectId !== null && existing.projectId !== projectId))) return null;
    if (existing?.manifest) {
      const { roots } = existing.manifest;
      if (existing.manifest.projectId !== projectId || roots.length !== input.codeWorkspace.roots.length ||
        input.codeWorkspace.roots.some(({ id, ref }) =>
          !roots.some(root => root.id === id && (ref === undefined || (root.kind === "repo" && root.ref === ref))))) {
        throw new ProjectCodeError("The Code roots of an existing session cannot change. Start a new session.", 409);
      }
      manifest = existing.manifest;
    } else {
      manifest = await validateCodeManifest(userId, projectId, input.codeWorkspace, signal);
    }
  }
  const boundManifest = manifest ? sql`${JSON.stringify(manifest)}::jsonb` : sql`null::jsonb`;
  // Recheck the membership grants in the statement committing the manifest.
  const grants = !manifest ? sql`true` : sql`not exists (
    select 1 from jsonb_array_elements(${boundManifest}->'roots') as r(root)
    where case when root->>'kind' = 'repo' then not exists (
      select 1 from project_pin pp join workbench_pin wp on wp.id = pp.pin_id
      where pp.project_id = ${projectId} and pp.id = root->>'grantId'
        and wp.user_id = ${userId} and wp.id = root->>'id'
        and lower(wp.owner || '/' || wp.name) = root->>'repo'
    ) else not exists (
      select 1 from project p cross join lateral jsonb_array_elements(p.code_config->'folders') as f(folder)
      where p.id = ${projectId} and p.user_id = ${userId} and folder->>'id' = root->>'id'
    ) end
  )`;
  const canBindManifest = !manifest ? sql`true` : sql`kind = 'chat' and work_mode = 'coder'
    and (project_id is null or project_id = ${projectId})
    and (code_manifest - 'provisioned' = ${boundManifest} - 'provisioned'
      or (code_manifest is null and pearl_chat_next_index(id) = 0))`;
  const write = input.chatId
    ? sql`update chat set
        eve_only = true, eve_session = case when ${sameWriter} then eve_session else ${session} end,
        pending_user_message = ${message},
        pending_user_message_created_at = ${message ? sql`now()` : sql`null`},
        project_id = coalesce(project_id, ${projectId}),
        code_manifest = coalesce(code_manifest, ${boundManifest}),
        updated_at = now()
      where id = ${input.chatId} and user_id = ${userId} and ${ownedProject}
        and ${expectedWriter} and ${expectedTail} and (${sameWriter} or ${canBind}) and ${canBindManifest} and ${grants}
      returning id, title, project_id, work_mode`
    : sql`insert into chat (id,user_id,title,kind,eve_only,eve_session,project_id,
        builtin_specialist_key,work_mode,pending_user_message,pending_user_message_created_at,code_manifest)
      select ${randomUUID()},${userId},${createFallbackTitle(message ?? "")},
        ${input.kind},true,${session},${projectId},${specialist},${workMode},${message},
        ${message ? sql`now()` : sql`null::timestamp`},${boundManifest}
      where ${ownedProject} and ${grants}
      returning id, title, project_id, work_mode`;
  try {
    const result = await db.execute<PreparedChat>(sql`
      with prepared as (${write}), receipt as (
        insert into chat_preparation (user_id,request_id,chat_id,fingerprint)
        select ${userId},${input.requestId},id,${fingerprint} from prepared
        returning chat_id
      )
      select id,title,project_id as "projectId",work_mode as "workMode"
      from prepared join receipt on id = chat_id
    `);
    if (result.rows[0]) return result.rows[0];
  } catch (error) {
    const pg = (error as { cause?: { code?: string; constraint?: string } }).cause;
    if (!isSessionInUse(error) && (pg?.code !== "23505" || pg.constraint !== "chat_preparation_pkey")) throw error;
  }
  return replay();
}
