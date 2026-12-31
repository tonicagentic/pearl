import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNotNull, like, sql } from "drizzle-orm";

import {
  MAX_CODE_ROOTS, ProjectCodeError, publicCodeRoot,
  type CodeManifest, type CodeSessionRoot, type CodeWorkspaceInput, type ProjectCodeConfig, type ProjectCodePatch,
} from "@/lib/coder/project-code-model";
import { assertGitHubRootAccess, resolveGitHubBranch } from "@/lib/coder/project-code-github";
import { db } from "./client.ts";
import { chat, project, projectPin, sandboxOpen, workbenchPin } from "./schema.ts";

function defaultConfig(): ProjectCodeConfig {
  return { settings: { defaultEnvironment: "cloud" }, repos: {}, folders: [] };
}

async function listRootGrants(userId: string, projectId: string, config: ProjectCodeConfig) {
  const pins = await db.select({
    id: workbenchPin.id, owner: workbenchPin.owner, name: workbenchPin.name, grantId: projectPin.id,
  }).from(projectPin)
    .innerJoin(workbenchPin, eq(workbenchPin.id, projectPin.pinId))
    .where(and(eq(projectPin.projectId, projectId), eq(workbenchPin.userId, userId)))
    .orderBy(asc(projectPin.sortOrder), asc(workbenchPin.owner), asc(workbenchPin.name));
  return [
    ...pins.map(pin => ({
      id: pin.id, kind: "repo" as const, alias: config.repos[pin.grantId]?.alias ?? pin.name,
      repo: `${pin.owner}/${pin.name}`.toLowerCase(), defaultRef: config.repos[pin.grantId]?.defaultRef,
      grantId: pin.grantId,
    })),
    ...config.folders,
  ];
}

export async function getProjectCode(userId: string, projectId: string) {
  const owned = and(eq(project.userId, userId), eq(project.id, projectId));
  const [row] = await db.select({ config: project.codeConfig }).from(project).where(owned);
  if (!row) throw new ProjectCodeError("Project not found.", 404);
  const config = row.config ? structuredClone(row.config) : defaultConfig();
  return { storedConfig: row.config, config, roots: await listRootGrants(userId, projectId, config), owned };
}

export async function projectCodeEnvelope(userId: string, projectId: string) {
  const { config, roots } = await getProjectCode(userId, projectId);
  const rows = await db.select({
    id: chat.id, title: chat.title, updatedAt: chat.updatedAt, manifest: chat.codeManifest,
  }).from(chat).where(and(
    eq(chat.userId, userId), eq(chat.projectId, projectId), eq(chat.kind, "chat"),
    eq(chat.workMode, "coder"), isNotNull(chat.codeManifest),
    sql`jsonb_array_length(${chat.codeManifest}->'roots') > 0`,
    sql`${chat.codeManifest}->>'projectId' = ${projectId}`,
  )).orderBy(desc(chat.updatedAt), asc(chat.id));
  return {
    settings: config.settings,
    roots: roots.map(root => {
      if (root.kind === "folder") return root;
      const { grantId: _grant, ...publicRoot } = root;
      return { ...publicRoot, bindingGeneration: _grant };
    }),
    sessions: rows.map(row => ({
      id: row.id, title: row.title, updatedAt: row.updatedAt.toISOString(),
      roots: row.manifest!.roots.map(publicCodeRoot),
    })),
  };
}

export async function patchProjectCode(
  userId: string, projectId: string, patch: ProjectCodePatch, signal?: AbortSignal,
) {
  const { config, roots, owned, storedConfig } = await getProjectCode(userId, projectId);
  const { root, addFolder, removeFolderId, defaultEnvironment, cloudVcpus, cloudTimeoutMinutes } = patch;
  if (defaultEnvironment !== undefined) config.settings.defaultEnvironment = defaultEnvironment;
  if (cloudVcpus === null) delete config.settings.cloudVcpus;
  else if (cloudVcpus !== undefined) config.settings.cloudVcpus = cloudVcpus;
  if (cloudTimeoutMinutes === null) delete config.settings.cloudTimeoutMinutes;
  else if (cloudTimeoutMinutes !== undefined) config.settings.cloudTimeoutMinutes = cloudTimeoutMinutes;
  if (root) {
    const existing = roots.find(item => item.id === root.id);
    if (!existing) throw new ProjectCodeError("Project Code root not found.", 404);
    if (existing.kind === "repo") {
      if (root.defaultRef) await resolveGitHubBranch(userId, existing.repo, root.defaultRef, signal);
      config.repos = Object.fromEntries(roots.flatMap(item =>
        item.kind === "repo" && config.repos[item.grantId] ? [[item.grantId, config.repos[item.grantId]]] : []));
      config.repos[existing.grantId] = {
        ...config.repos[existing.grantId],
        ...(root.alias !== undefined ? { alias: root.alias } : {}),
        ...(root.defaultRef != null ? { defaultRef: root.defaultRef } : {}),
      };
      if (root.defaultRef === null) delete config.repos[existing.grantId].defaultRef;
    } else {
      if (root.defaultRef) throw new ProjectCodeError("Folders do not have branches.", 400);
      if (root.alias !== undefined) config.folders = config.folders.map(folder =>
        folder.id === root.id ? { ...folder, alias: root.alias! } : folder);
    }
  }
  if (removeFolderId) config.folders = config.folders.filter(folder => folder.id !== removeFolderId);
  if (addFolder) {
    if (config.folders.length >= 32) throw new ProjectCodeError("This project already has 32 Code folders.", 409);
    config.folders = [...config.folders, { id: randomUUID(), alias: addFolder.alias, kind: "folder" }];
  }
  if (new Set(config.folders.map(folder => folder.alias.toLowerCase())).size !== config.folders.length) {
    throw new ProjectCodeError("Choose a different folder alias.", 409);
  }
  const expected = storedConfig ? sql`${JSON.stringify(storedConfig)}::jsonb` : sql`null::jsonb`;
  const [updated] = await db.update(project).set({ codeConfig: config }).where(and(
    owned, sql`${project.codeConfig} IS NOT DISTINCT FROM ${expected}`,
  )).returning({ id: project.id });
  if (!updated) throw new ProjectCodeError("Code settings changed. Refresh and retry.", 409);
  if (removeFolderId) await stopProjectCodeRootWorkspaces(userId, projectId, { id: removeFolderId }).catch(() => {
    console.error("[project-code] could not stop sandboxes after removing a folder");
  });
  return projectCodeEnvelope(userId, projectId);
}

/** Revoke running access immediately when a user removes a project grant.
 * The runtime independently rechecks before every new attach/operation. */
export async function stopProjectCodeRootWorkspaces(
  userId: string, projectId?: string, root?: { id: string; grantId?: string },
) {
  const rows = await db.select({
    chatId: chat.id, projectId: sql<string | null>`${chat.codeManifest}->>'projectId'`,
  }).from(chat).where(and(
    eq(chat.userId, userId), isNotNull(chat.codeManifest),
    sql`jsonb_array_length(${chat.codeManifest}->'roots') > 0`,
    projectId ? sql`${chat.codeManifest}->>'projectId' = ${projectId}` : undefined,
    root ? sql`exists (select 1 from jsonb_array_elements(${chat.codeManifest}->'roots') as r(root)
      where root->>'id' = ${root.id}
        ${root.grantId ? sql`and root->>'grantId' = ${root.grantId}` : sql``})` : undefined,
  ));
  if (!rows.length) return;
  const { closeProjectCodeWorkspace, projectWorkspaceName } = await import("@/lib/coder/project-code-lifecycle");
  const open = await db.select({ id: sandboxOpen.sandboxId }).from(sandboxOpen).where(and(
    eq(sandboxOpen.userId, userId), like(sandboxOpen.sandboxId, "pearl-project-code-%"),
  ));
  const names = new Set(open.map(row => row.id));
  const results = await Promise.allSettled(rows
    .filter(row => names.has(projectWorkspaceName(userId, row.chatId, row.projectId)))
    .map(row => closeProjectCodeWorkspace({ userId, chatId: row.chatId }, row.projectId)));
  if (results.some(result => result.status === "rejected")) {
    console.error("[project-code] could not stop all sandboxes after revoking access");
  }
}

export async function validateCodeManifest(
  userId: string, projectId: string, input: CodeWorkspaceInput, signal?: AbortSignal,
): Promise<CodeManifest> {
  const { config, roots } = await getProjectCode(userId, projectId);
  const selected = await Promise.all(input.roots.map(async ({ id, ref }): Promise<CodeSessionRoot> => {
    const root = roots.find(root => root.id === id);
    if (!root) throw new ProjectCodeError("A selected root is no longer in this project.", 409);
    if (root.kind === "folder") {
      if (ref !== undefined) throw new ProjectCodeError("Folders do not have branches.", 400);
      return root;
    }
    return { ...root, ref: await resolveGitHubBranch(userId, root.repo, ref ?? root.defaultRef, signal) };
  }));
  const { getSandboxSettings } = await import("@/lib/sandbox/store");
  const defaults = await getSandboxSettings(userId);
  return { projectId, roots: selected, settings: {
    defaultEnvironment: "cloud",
    cloudVcpus: config.settings.cloudVcpus ?? defaults.coderVcpus,
    cloudTimeoutMinutes: config.settings.cloudTimeoutMinutes ?? defaults.coderTimeoutMinutes,
  } };
}

export async function getChatCodeWorkspace(userId: string, chatId: string) {
  const [row] = await db.select({
    projectId: chat.projectId, workMode: chat.workMode, kind: chat.kind,
    manifest: chat.codeManifest,
    sessionId: sql<string | null>`${chat.eveSession}->>'sessionId'`,
  }).from(chat).where(and(eq(chat.id, chatId), eq(chat.userId, userId)));
  return row ?? null;
}

export async function getProjectCodeChatByWriter(sessionId: string, userId?: string) {
  const [row] = await db.select({
    chatId: chat.id, userId: chat.userId, projectId: sql<string | null>`${chat.codeManifest}->>'projectId'`,
  }).from(chat).where(and(
    sql`${chat.eveSession}->>'sessionId' = ${sessionId}`, isNotNull(chat.codeManifest),
    sql`jsonb_array_length(${chat.codeManifest}->'roots') > 0`,
    userId ? eq(chat.userId, userId) : undefined,
  )).limit(1);
  return row ?? null;
}

export async function markProjectCodeProvisioned(
  userId: string, chatId: string, manifest: CodeManifest, sessionId?: string,
) {
  const { provisioned: _provisioned, ...identity } = manifest;
  const [updated] = await db.update(chat).set({
    codeManifest: sql`jsonb_set(${chat.codeManifest}, '{provisioned}', 'true'::jsonb)`,
  }).where(and(
    eq(chat.id, chatId), eq(chat.userId, userId),
    sql`${chat.projectId} is not distinct from ${manifest.projectId}::text`,
    eq(chat.workMode, "coder"), eq(chat.kind, "chat"),
    manifest.profileId ? sql`${chat.codeManifest}->'provisioned' is null` : undefined,
    sql`${chat.codeManifest} - 'provisioned' = ${JSON.stringify(identity)}::jsonb`,
    sessionId ? sql`${chat.eveSession}->>'sessionId' = ${sessionId}` : undefined,
  )).returning({ id: chat.id });
  return Boolean(updated);
}

export async function authorizeCodeManifest(userId: string, manifest: CodeManifest, signal?: AbortSignal) {
  if (manifest.kind === "bash" || !manifest.roots.length || manifest.roots.length > MAX_CODE_ROOTS) {
    throw new ProjectCodeError("Invalid Project Code session.", 409);
  }
  if (manifest.projectId === null) {
    const [root] = manifest.roots;
    if (manifest.version !== 1 || manifest.kind !== "code" || !manifest.settings ||
      manifest.roots.length !== 1 || root.kind !== "repo" || root.id !== manifest.profileId) {
      throw new ProjectCodeError("Invalid standalone Code session.", 409);
    }
    const grant = await db.execute(sql`
      select 1 from code_repo_grant where user_id = ${userId} and profile_id = ${root.id}
        and id = ${root.grantId} and repo = ${root.repo}
    `);
    if (!grant.rows.length) throw new ProjectCodeError("This Code profile was revoked.", 403);
    await assertGitHubRootAccess(userId, manifest.roots, signal);
    return manifest.settings;
  }
  const { config, roots } = await getProjectCode(userId, manifest.projectId);
  for (const root of manifest.roots) {
    const grant = roots.find(candidate => candidate.id === root.id);
    if (!grant || grant.kind !== root.kind ||
      (root.kind === "repo" && (grant.kind !== "repo" || grant.grantId !== root.grantId || grant.repo !== root.repo))) {
      throw new ProjectCodeError("A Project Code root was revoked. Start a new session with the current roots.", 403);
    }
  }
  await assertGitHubRootAccess(userId, manifest.roots, signal);
  return manifest.settings ?? config.settings;
}
