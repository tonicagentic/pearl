import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { resolveGitHubBranch } from "@/lib/coder/project-code-github";
import { validateShellCommand } from "@/lib/coder/workspace-files";
import {
  ProjectCodeError, publicCodeRoot, type CodeManifest, type CodeProfile,
} from "@/lib/coder/project-code-model";
import { getSandboxSettings } from "@/lib/sandbox/store";
import { db } from "./client.ts";
import { stopProjectCodeRootWorkspaces } from "./project-code.ts";

export async function codeCatalog(userId: string) {
  // Discovery deliberately never attaches to a VM or contacts GitHub.
  const [profiles, sessions] = await Promise.all([
    db.execute<{ id: string; config: CodeProfile }>(sql`
      select id, config from code_profile where user_id = ${userId} order by updated_at desc, id
    `),
    db.execute<{
      id: string; title: string; updated_at: string | Date; roots: CodeManifest["roots"];
      project_id: string | null; setup: string[] | null;
    }>(sql`
      select id, title, updated_at, project_id, code_manifest->'roots' as roots,
             code_manifest->'setup' as setup from chat
      where user_id = ${userId} and kind = 'chat' and work_mode = 'coder'
        and jsonb_array_length(code_manifest->'roots') > 0
        and project_id is not distinct from (code_manifest->>'projectId')
      order by updated_at desc, id
    `),
  ]);
  return {
    version: 1,
    capabilities: { sandbox: 1, profiles: 1, files: 1, git: 1, runs: 1 },
    profiles: profiles.rows.map(({ id, config }) => ({ ...config, id })),
    sessions: sessions.rows.map(({ id, title, updated_at, project_id, roots, setup }) => ({
      id, title, projectId: project_id, updatedAt: new Date(updated_at).toISOString(), roots: roots.map(publicCodeRoot),
      setup: setup ?? [],
    })),
  };
}

export async function saveCodeProfile(userId: string, input: CodeProfile, signal?: AbortSignal) {
  const { id, ...config } = input;
  try {
    for (const command of typeof config.setup === "string" ? [config.setup] : config.setup ?? []) {
      validateShellCommand(command);
    }
  } catch {
    throw new ProjectCodeError("Use the approved GitHub tools for remote operations, not setup commands.", 400);
  }
  await resolveGitHubBranch(userId, config.repo, config.ref, signal);
  const value = sql`${JSON.stringify(config)}::jsonb`;
  // Keep older grants until explicit deletion. Changing a profile's repo,
  // branch or setup must not silently retarget any existing checkout.
  const write = id
    ? sql`update code_profile set config = ${value}, updated_at = now()
          where id = ${id} and user_id = ${userId}`
    : sql`insert into code_profile(id,user_id,config) values (${randomUUID()},${userId},${value})`;
  const { rows } = await db.execute<{ id: string }>(sql`
    with saved as (${write} returning id, user_id), granted as (
      insert into code_repo_grant(id,user_id,profile_id,repo)
      select ${randomUUID()}::uuid, user_id, id, ${config.repo} from saved
      on conflict (user_id,profile_id,repo) do nothing
    ) select id from saved
  `);
  if (!rows.length) throw new ProjectCodeError("Code profile not found.", 404);
  return { ...config, id: rows[0].id };
}

export async function deleteCodeProfile(userId: string, id: string) {
  const deleted = await db.execute(sql`
    delete from code_profile where user_id = ${userId} and id = ${id} returning id
  `);
  if (!deleted.rows.length) throw new ProjectCodeError("Code profile not found.", 404);
  await stopProjectCodeRootWorkspaces(userId, undefined, { id }).catch(() => {
    console.error("[code] could not stop all revoked profile sandboxes");
  });
  return { deleted: true };
}

export async function resolveProfileManifest(userId: string, id: string, signal?: AbortSignal): Promise<CodeManifest> {
  const { rows: [row] } = await db.execute<{ config: CodeProfile; grant_id: string }>(sql`
    select p.config, g.id as grant_id from code_profile p join code_repo_grant g
      on g.user_id = p.user_id and g.profile_id = p.id and g.repo = p.config->>'repo'
    where p.user_id = ${userId} and p.id = ${id}
  `);
  if (!row) throw new ProjectCodeError("Code profile not found.", 404);
  const { repo, ref, vcpus, timeoutMinutes, setup } = row.config;
  const [branch, defaults] = await Promise.all([
    resolveGitHubBranch(userId, repo, ref, signal), getSandboxSettings(userId),
  ]);
  return {
    version: 1, kind: "code", projectId: null, profileId: id,
    roots: [{ kind: "repo", id, grantId: row.grant_id, repo, ref: branch, alias: repo.split("/")[1] }],
    settings: {
      defaultEnvironment: "cloud", cloudVcpus: vcpus ?? defaults.coderVcpus,
      cloudTimeoutMinutes: timeoutMinutes ?? defaults.coderTimeoutMinutes,
    },
    setup: typeof setup === "string" ? [setup] : setup ?? [],
  };
}
