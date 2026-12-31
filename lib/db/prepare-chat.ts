import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getChatMessageLengthError } from "@/lib/chat/limits";
import { createFallbackTitle } from "@/lib/chat/title";
import { db } from "@/lib/db/client";
import { chatSessionInput, chatWriteGuard, isSessionInUse } from "@/lib/db/chat-write";
import { isBuiltinSpecialistSlug } from "@/lib/builtin-specialists/catalog";
import { isWorkMode, normalizeWorkMode, type WorkMode } from "@/lib/work-mode";
import { codeWorkspaceInput, ProjectCodeError, sandboxSelection, type CodeManifest } from "@/lib/coder/project-code-model";
import type { ClientSessionState } from "eve/client";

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
  sessionBinding: z.literal("server").optional(),
  replaceSession: z.boolean().optional(),
  codeWorkspace: codeWorkspaceInput.optional(),
  sandbox: sandboxSelection.optional(),
}).refine(({ sandbox, kind, codeWorkspace, projectId, workMode }) => !sandbox || (
  kind === "chat" && (sandbox.kind === "bash" ? !codeWorkspace :
    !sandbox.profileId || (!projectId && !codeWorkspace && (!workMode || workMode === "coder")))
), "Select one compatible sandbox and workspace.").refine(input => !input.codeWorkspace ||
  (input.projectId && input.workMode === "coder" && input.kind === "chat"),
"A Code workspace requires a project and a private Code chat.").refine(input =>
  input.sessionBinding === "server"
    ? input.session == null && (input.chatId
      ? input.expectedSessionId !== undefined && input.expectedNextIndex !== undefined &&
        (!input.replaceSession || input.expectedSessionId !== null)
      : !input.replaceSession && input.expectedSessionId == null && (input.expectedNextIndex ?? 0) === 0)
    : input.replaceSession === undefined,
"A server binding requires the current session and transcript tail for an existing chat.");
type Preparation = z.infer<typeof prepareChatInput>;
type PreparedChat = {
  id: string; title: string; projectId: string | null; workMode: WorkMode;
  session?: ClientSessionState;
};
type Prewarm = (signal?: AbortSignal) => Promise<ClientSessionState>;

/** One statement on Neon HTTP. A receipt conflict rolls back the entire write,
 * including a competing insert, so a lost response can't create a second chat.
 * Never advance a stored stream cursor independently of its saved transcript. */
export async function prepareChat(
  userId: string, input: Preparation, signal?: AbortSignal, prewarm?: Prewarm,
): Promise<PreparedChat | null> {
  const message = input.message || null;
  const specialist = input.builtinSpecialistKey ?? null;
  const projectId = input.projectId ?? null;
  // Only creation seeds the mode. An existing writer may have a stale pin;
  // only an explicit PATCH can change it, even on a preparation retry.
  const defaultMode = normalizeWorkMode(specialist);
  const workMode = input.workMode ?? (input.sandbox?.kind === "code" ? "coder" : defaultMode);
  const serverBound = input.sessionBinding === "server";
  if (serverBound && !prewarm) return null;
  const createKey = serverBound && !input.chatId
    ? createHash("sha256").update(input.requestId).digest("hex")
    : null;
  const needsSession = serverBound && (!input.expectedSessionId || input.replaceSession === true);
  let initial = input.session?.streamIndex === 0 ? input.session : null;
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
    ...(input.sandbox ? [{ sandbox: input.sandbox }] : []),
    ...(serverBound ? [{ serverBound: true, replaceSession: input.replaceSession === true }] : []),
  ])).digest("hex");
  const ownedProject = sql`(${projectId}::text is null or exists
    (select 1 from project where id = ${projectId} and user_id = ${userId}))`;
  // UPDATE rechecks its predicates on a concurrent version of the row. The
  // volatile tail lookup sees that version's events too. A same-session
  // preparation never writes the caller's cursor over committed progress.
  const expectedWriter = expectedSessionId === undefined ? sql`true`
    : sql`eve_session->>'sessionId' is not distinct from ${expectedSessionId}::text`;
  const expectedTail = expectedNextIndex === undefined ? sql`true`
    : sql`pearl_chat_next_index(id) = ${expectedNextIndex}`;
  // The format is server-only and includes the concrete session in the
  // receipt. An identical request can recover its binding after commit, even
  // if the message subsequently advanced the cursor or cleared the pending UI.
  const receiptPrefix = `server:${fingerprint}:`;
  const receiptFingerprint = (session: ReturnType<typeof sql>) => serverBound
    ? sql`(${receiptPrefix} || (${session}->>'sessionId'))`
    : sql`${fingerprint}`;
  const sessionResult = (session: ReturnType<typeof sql>) => serverBound
    ? sql`, ${session} - '_archiveStart' - '_archiveFrom' - '_pearlServerBound' as session`
    : sql``;
  const replay = async () => (await db.execute<PreparedChat>(sql`
    select c.id,c.title,c.project_id as "projectId",c.work_mode as "workMode"
      ${sessionResult(sql`c.eve_session`)}
    from chat_preparation p join chat c on c.id = p.chat_id and c.user_id = p.user_id
    where p.user_id = ${userId} and p.request_id = ${input.requestId}
      and p.fingerprint = ${receiptFingerprint(sql`c.eve_session`)}
      ${serverBound ? sql`` : sql`and c.pending_user_message is not distinct from ${message}
        and eve_session->>'sessionId' is not distinct from
          ${input.session?.sessionId ?? expectedSessionId ?? null}::text
        and ${expectedTail} and p.created_at > now() - interval '5 minutes'`}
  `)).rows[0] ?? null;
  if (serverBound) {
    const previous = await replay();
    if (previous) return previous;
  }
  let manifest: CodeManifest | null = null;
  if (input.codeWorkspace || input.sandbox) {
    // Replay before resolving mutable default branches or calling GitHub.
    const previous = serverBound ? null : await replay();
    if (previous) return previous;
    const { getChatCodeWorkspace, validateCodeManifest } = await import("@/lib/db/project-code");
    const existing = input.chatId ? await getChatCodeWorkspace(userId, input.chatId) : null;
    const profileId = input.sandbox?.kind === "code" ? input.sandbox.profileId : undefined;
    if (input.chatId && (!existing || existing.kind !== "chat" ||
      ((input.codeWorkspace || profileId) && existing.workMode !== "coder") ||
      (existing.projectId !== null && (profileId || (projectId && existing.projectId !== projectId))))) return null;
    if (existing?.manifest) {
      const { roots, kind = "code" } = existing.manifest;
      if (kind !== (input.sandbox?.kind ?? "code") ||
        (profileId && existing.manifest.profileId !== profileId) ||
        (input.codeWorkspace && (existing.manifest.projectId !== projectId ||
          roots.length !== input.codeWorkspace.roots.length ||
          input.codeWorkspace.roots.some(({ id, ref }) =>
            !roots.some(root => root.id === id && (ref === undefined || (root.kind === "repo" && root.ref === ref))))))) {
        throw new ProjectCodeError("The Code roots of an existing session cannot change. Start a new session.", 409);
      }
      manifest = existing.manifest;
    } else if (input.codeWorkspace && projectId) {
      manifest = await validateCodeManifest(userId, projectId, input.codeWorkspace, signal);
      if (input.sandbox) Object.assign(manifest, input.sandbox);
    } else if (profileId) {
      const { resolveProfileManifest } = await import("@/lib/db/code-profiles");
      manifest = await resolveProfileManifest(userId, profileId, signal);
    } else if (input.sandbox) {
      manifest = { ...input.sandbox, projectId: existing?.projectId ?? projectId, roots: [] };
    }
  }
  const boundManifest = manifest ? sql`${JSON.stringify(manifest)}::jsonb` : sql`null::jsonb`;
  // Recheck the membership grants in the statement committing the manifest.
  const grants = !manifest?.roots.length ? sql`true` : manifest.profileId ? sql`exists (
    select 1 from code_repo_grant where user_id = ${userId} and profile_id = ${manifest.profileId}
      and id::text = ${boundManifest}->'roots'->0->>'grantId' and repo = ${boundManifest}->'roots'->0->>'repo'
  )` : sql`not exists (
    select 1 from jsonb_array_elements(${boundManifest}->'roots') as r(root)
    where case when root->>'kind' = 'repo' then not exists (
      select 1 from project_pin pp join workbench_pin wp on wp.id = pp.pin_id
      where pp.project_id = ${manifest.projectId} and pp.id = root->>'grantId'
        and wp.user_id = ${userId} and wp.id = root->>'id'
        and lower(wp.owner || '/' || wp.name) = root->>'repo'
    ) else not exists (
      select 1 from project p cross join lateral jsonb_array_elements(p.code_config->'folders') as f(folder)
      where p.id = ${manifest.projectId} and p.user_id = ${userId} and folder->>'id' = root->>'id'
    ) end
  )`;
  const canBindManifest = !manifest
    ? sql`(${projectId}::text is null or code_manifest is null or code_manifest->>'projectId' = ${projectId})`
    : sql`kind = 'chat' ${manifest.roots.length ? sql`and work_mode = 'coder'` : sql``}
    and coalesce(project_id, ${projectId}) is not distinct from ${manifest.projectId}::text
    and (code_manifest - 'provisioned' = ${boundManifest} - 'provisioned'
      or (code_manifest is null and pearl_chat_next_index(id) = 0))`;
  if (needsSession) {
    // Deny foreign/deleted chats and obviously stale generations before
    // starting an eve run. Repeat the checks at the atomic write boundary.
    const eligible = await db.execute(sql`
      select 1 where ${ownedProject} and ${grants}
        and not exists (select 1 from chat_preparation
          where user_id = ${userId} and request_id = ${input.requestId})
        ${createKey ? sql`and not exists (select 1 from chat_create_key
          where user_id = ${userId} and request_digest = ${createKey})` : sql``}
        ${input.chatId ? sql`and exists (select 1 from chat
          where id = ${input.chatId} and user_id = ${userId}
            and ${expectedWriter} and ${expectedTail} and ${canBindManifest})` : sql``}
    `);
    if (!eligible.rows.length) return replay();
    initial = await prewarm!(signal);
  }
  const session = initial
    ? sql`${JSON.stringify(serverBound ? { ...initial, _pearlServerBound: true } : initial)}::jsonb`
    : sql`null::jsonb`;
  const sameWriter = sql`eve_session->>'sessionId' is not distinct from
    ${initial?.sessionId ?? input.session?.sessionId ?? expectedSessionId ?? null}::text`;
  const canBind = !initial ? sql`false` : guarded ? sql`true`
    : sql`(eve_session is null and pearl_chat_next_index(id) = 0)`;
  // An old client could supply the legacy cursor's sessionId. It is not
  // sufficient proof to grant eve/server read access or upgrade that binding.
  const canReuse = serverBound && !needsSession
    ? sql`eve_session->'_pearlServerBound' = 'true'::jsonb`
    : sql`true`;
  // The legacy bind trigger otherwise marks a new writer's history current
  // if it sees no client-written chat_event text. An expired, empty claim
  // takes the trigger's rebind path without claiming any actual history.
  const historyClaim = needsSession && input.chatId ? sql`
    history_claim = '{"sessionId":null,"expiresAt":0,"afterIndex":-1,"ids":[]}'::jsonb,` : sql``;
  const write = input.chatId
    ? sql`update chat set
        eve_only = true, eve_session = case when ${sameWriter} then eve_session else ${session} end,
        ${historyClaim}
        pending_user_message = ${message},
        pending_user_message_created_at = ${message ? sql`now()` : sql`null`},
        project_id = coalesce(project_id, ${projectId}),
        code_manifest = coalesce(code_manifest, ${boundManifest}),
        updated_at = now()
      where id = ${input.chatId} and user_id = ${userId} and ${ownedProject}
        and ${expectedWriter} and ${expectedTail} and (${sameWriter} or ${canBind})
        and ${canReuse} and ${canBindManifest} and ${grants}
      returning id, title, project_id, work_mode, eve_session`
    : sql`insert into chat (id,user_id,title,kind,eve_only,eve_session,project_id,
        builtin_specialist_key,work_mode,pending_user_message,pending_user_message_created_at,code_manifest)
      select ${randomUUID()},${userId},${createFallbackTitle(message ?? "")},
        ${input.kind},true,${session},${projectId},${specialist},${workMode},${message},
        ${message ? sql`now()` : sql`null::timestamp`},${boundManifest}
      where ${ownedProject} and ${grants}
      returning id, title, project_id, work_mode, eve_session`;
  try {
    const result = await db.execute<PreparedChat>(sql`
      with prepared as (${write}), receipt as (
        insert into chat_preparation (user_id,request_id,chat_id,fingerprint)
        select ${userId},${input.requestId},id,${receiptFingerprint(sql`eve_session`)} from prepared
        returning chat_id
      )
      ${serverBound ? sql`, archive_binding as (
        insert into chat_archive_session (session_id, chat_id)
        select eve_session->>'sessionId', id from prepared
        on conflict (session_id) do nothing
      )` : sql``}
      ${createKey ? sql`, consumed_create_key as (
        insert into chat_create_key (user_id, request_digest)
        select ${userId}, ${createKey} from prepared
      )` : sql``}
      select id,title,project_id as "projectId",work_mode as "workMode"
        ${sessionResult(sql`eve_session`)}
      from prepared join receipt on id = chat_id
    `);
    if (result.rows[0]) return result.rows[0];
  } catch (error) {
    const pg = (error as { cause?: { code?: string; constraint?: string } }).cause;
    if (!isSessionInUse(error) && (pg?.code !== "23505" ||
      (pg.constraint !== "chat_preparation_pkey" && pg.constraint !== "chat_create_key_pkey"))) throw error;
  }
  return replay();
}
