import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { inlineCodeSession } from "@/agent/lib/code-connection";
import { requireCoderUserId } from "@/lib/coder/principal";
import { CODE_REPO_DIR, getCodeWorkspace, verifyCodeWorkspaceOwner } from "@/lib/coder/workspace";
import { repoCommand, repoFile, repoPath } from "@/lib/coder/workspace-files";
import {
  branchName, commitSha, featureBranch, openDraftPr, pushRepo, repoSlug, syncRepo,
} from "@/lib/coder/workspace-git";
import { scrubSecrets } from "@/lib/workbench/approvals";

const target = { repo: repoSlug, branch: featureBranch, sha: commitSha };
const tools = {
  repo_create: defineTool({
    availableInSubagents: false,
    deferred: true,
    description: "Create a new private repository on the signed-in user's GitHub account only when requested. Use the returned full name for checkout.",
    inputSchema: z.strictObject({
      name: z.string().regex(/^(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i),
    }),
    approval: {
      request: always(),
      prompt: ({ input }) => `Create private repository ${input.name} on your GitHub account with an initial README?`,
    },
    async execute({ name }, ctx) {
      const { userId } = await verifyCodeWorkspaceOwner(ctx);
      const { getGithubUserToken } = await import("@/lib/connections/tokens");
      const token = await getGithubUserToken(userId);
      const response = await fetch("https://api.github.com/user/repos", {
        method: "POST", redirect: "error", cache: "no-store",
        signal: AbortSignal.any([ctx.abortSignal, AbortSignal.timeout(20_000)]),
        headers: {
          authorization: `Bearer ${token}`, accept: "application/vnd.github+json",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name, private: true, auto_init: true }),
      });
      if (!response.ok) throw new Error(`GitHub returned ${response.status}. Check existing repositories and access before retrying.`);
      const result = await response.json();
      const repo = repoSlug.parse(result.full_name);
      if (result.private !== true) throw new Error("Could not verify repository visibility. Stop before publishing any files.");
      return { status: "ok", repo, url: `https://github.com/${repo}` };
    },
  }),
  repo_checkout: defineTool({
    availableInSubagents: false,
    description: "Open or resume this chat's GitHub checkout. Preserves local changes. Use repo_shell for git switch -c, inspection and local commits.",
    inputSchema: z.object({ repo: repoSlug }),
    async execute({ repo }, ctx) {
      const status = await repoCommand(ctx, repo, "git status --short --branch && (git rev-parse -q --verify HEAD || true)");
      return { repo, directory: CODE_REPO_DIR, ...status };
    },
  }),
  repo_read: defineTool({
    availableInSubagents: false,
    description: "Read up to 400 lines of a UTF-8 file in the Code checkout. Paths are repo-relative.",
    inputSchema: z.object({
      repo: repoSlug, path: repoPath, startLine: z.number().int().positive().nullish(),
    }),
    execute: ({ repo, path, startLine }, ctx) => repoFile(ctx, { repo, path, startLine }),
  }),
  repo_edit: defineTool({
    availableInSubagents: false,
    description: "Replace one unique, exact oldText in a repo file. Omit oldText only to create a new file. No commits or pushes.",
    inputSchema: z.object({
      repo: repoSlug, path: repoPath,
      oldText: z.string().min(1).max(100_000).nullish(), newText: z.string().max(100_000),
    }),
    execute: (input, ctx) => repoFile(ctx, input),
  }),
  repo_shell: defineTool({
    availableInSubagents: false,
    description: "Run local bash in the Code checkout for search, installs, tests, builds, git diff and local commits. No credentials. Never use for remote writes or secrets; use repo_sync, repo_push and repo_draft_pr.",
    inputSchema: z.object({
      repo: repoSlug, command: z.string().min(1).max(16_000),
      timeoutMs: z.number().int().min(1000).max(300_000).nullish(),
    }),
    execute: ({ repo, command, timeoutMs }, ctx) => repoCommand(ctx, repo, command, timeoutMs ?? undefined),
  }),
  repo_sync: defineTool({
    availableInSubagents: false,
    description: "Fetch a feature branch and its base, then merge the base into the feature branch in this checkout. Does not push. A conflict leaves markers in the worktree and lists the unmerged paths.",
    inputSchema: z.strictObject({
      repo: repoSlug,
      branch: featureBranch,
      base: branchName,
    }),
    async execute({ repo, branch, base }, ctx) {
      const sandbox = await getCodeWorkspace(ctx, repo);
      return syncRepo(ctx, sandbox, CODE_REPO_DIR, { repo, branch, base });
    },
  }),
  repo_push: defineTool({
    availableInSubagents: false,
    description: "Push the exact local HEAD commit to a feature branch in the same GitHub repo. No force or default branch pushes.",
    inputSchema: z.strictObject(target),
    approval: {
      request: async (ctx) => {
        const auth = requireCoderUserId(ctx.session.auth.current);
        if ("error" in auth || !inlineCodeSession(ctx, "github")) return "denied";
        const { getCoderSettings } = await import("@/lib/coder/settings-store");
        const settings = await getCoderSettings(auth.userId);
        return settings.pushApproval === "auto" ? "not-applicable" : "user-approval";
      },
      prompt: ({ input }) => `Push ${input.sha} to ${input.repo}:${input.branch}?`,
    },
    async execute({ repo, branch, sha }, ctx) {
      const sandbox = await getCodeWorkspace(ctx, repo);
      return pushRepo(ctx, sandbox, CODE_REPO_DIR, { repo, branch, sha });
    },
  }),
  repo_draft_pr: defineTool({
    availableInSubagents: false,
    description: "Open a GitHub draft pull request from an already-pushed feature branch at the specified commit. Always asks for approval.",
    inputSchema: z.strictObject({
      ...target, base: branchName, title: z.string().trim().min(1).max(256), body: z.string().max(32_000),
    }),
    approval: {
      request: always(),
      prompt: ({ input }) => scrubSecrets(
        `Open draft PR in ${input.repo} (${input.branch} → ${input.base}) at ${input.sha}: ${input.title}?`,
      ),
    },
    async execute(input, ctx) {
      // The branch is already on GitHub; don't resume a VM for an API call.
      await verifyCodeWorkspaceOwner(ctx);
      return openDraftPr(ctx, input);
    },
  }),
};

export default defineDynamic(ctx => inlineCodeSession(ctx, "github") ? tools : null);
