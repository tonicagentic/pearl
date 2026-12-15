import { randomUUID } from "node:crypto";
import type { NetworkPolicyRule, Sandbox } from "@vercel/sandbox";
import type { ToolContext } from "eve/tools";
import { z } from "zod";

import { withFileLock } from "@/lib/agent/file-mutex";
import { CODER_BASELINE_NETWORK_POLICY } from "@/lib/coder/network-policy";
import { DEFAULT_BRANCH_NAMES } from "@/lib/workbench/ship-gates";

export const repoSlug = z.string().max(140)
  .regex(/^[a-z0-9][a-z0-9-]{0,38}\/(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i)
  .toLowerCase().describe("GitHub owner/repo, not a URL.");

export const branchName = z.string().max(240)
  .regex(/^[a-z0-9_][a-z0-9_.-]*(?:\/[a-z0-9_][a-z0-9_.-]*)*$/i)
  .refine(name => !name.includes("..") && !/\.lock(?:\/|$)|\.$|^refs\/|^HEAD$/i.test(name));
export const featureBranch = branchName.refine(name => !DEFAULT_BRANCH_NAMES.has(name.toLowerCase()));
export const commitSha = z.string().regex(/^[a-f0-9]{40}$/).describe("Full git rev-parse HEAD SHA.");

export function baselinePolicy() {
  const allow: Record<string, NetworkPolicyRule[]> = {};
  for (const host of Object.keys(CODER_BASELINE_NETWORK_POLICY.allow)) allow[host] = [];
  return { allow };
}

async function tokenFor(userId: string) {
  const { getGithubUserToken } = await import("@/lib/connections/tokens");
  try {
    return await getGithubUserToken(userId);
  } catch {
    throw new Error("Connect GitHub in Settings and check access to this repository.");
  }
}

// Match only this git service, repository and invocation. Never send a real
// token in a command, file, URL or process environment. Updating the live
// Session (not the named Sandbox) also keeps grants out of resume defaults.
async function runGit(
  ctx: ToolContext, sandbox: Sandbox, repo: string, token: string,
  action: "clone" | "push", script: string, args: string[],
) {
  const session = sandbox.currentSession();
  const service = action === "clone" ? "git-upload-pack" : "git-receive-pack";
  const marker = randomUUID();
  const auth = `Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
  const headers = [{ key: { exact: "x-pearl-git" }, value: { exact: marker } }];
  const transform = [{ headers: { authorization: auth } }];
  const path = `/${repo}.git`;
  const networkPolicy = baselinePolicy();
  networkPolicy.allow["github.com"] = [
    {
      match: {
        method: ["GET"], path: { exact: `${path}/info/refs` }, headers,
        queryString: [{ key: { exact: "service" }, value: { exact: service } }],
      },
      transform,
    },
    { match: { method: ["POST"], path: { exact: `${path}/${service}` }, headers }, transform },
  ];
  try {
    await session.update({ networkPolicy }, { signal: ctx.abortSignal });
    const result = await session.runCommand({
      cmd: "bash", args: ["-eu", "-c", script, "git", `https://github.com${path}`, ...args],
      env: {
        GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraHeader",
        GIT_CONFIG_VALUE_0: `x-pearl-git: ${marker}`,
      },
      timeoutMs: 180_000, signal: ctx.abortSignal,
    });
    if (result.exitCode !== 0) throw new Error("git failed");
  } catch {
    // SDK errors may include the policy request; never forward it to eve.
    ctx.abortSignal?.throwIfAborted();
    throw new Error(`Git ${action} failed. Check access, branch history and repository rules.`);
  } finally {
    try {
      await session.update({ networkPolicy: baselinePolicy() });
    } catch {
      await sandbox.stop().catch(() => {});
      throw new Error("Could not restore the Code network policy. Reopen the workspace.");
    }
  }
}

export async function checkoutRepo(
  ctx: ToolContext, sandbox: Sandbox, repo: string, dir: string, userId: string,
) {
  // Stage beside the destination. Cancellation must not leave a partial tree
  // at the checkout path or overwrite work from another concurrent opener.
  await runGit(ctx, sandbox, repo, await tokenFor(userId), "clone", `
tmp=$(mktemp -d "$2.checkout.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
git -c core.hooksPath=/dev/null clone --quiet -- "$1" "$tmp"
git -C "$tmp" config user.name Pearl
git -C "$tmp" config user.email pearl@pearl.invalid
mv -Tn -- "$tmp" "$2"
`, [dir]);
}

async function github<T>(ctx: ToolContext, repo: string, token: string, path: string, body?: object) {
  const response = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method: body ? "POST" : "GET",
    redirect: "error", cache: "no-store",
    signal: AbortSignal.any([ctx.abortSignal, AbortSignal.timeout(20_000)]),
    headers: {
      authorization: `Bearer ${token}`, accept: "application/vnd.github+json",
      "content-type": "application/json", "x-github-api-version": "2022-11-28",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`GitHub returned ${response.status}. Check access and branch state.`);
  return await response.json() as T;
}

type PublishInput = { repo: string; branch: string; sha: string };
type DraftInput = PublishInput & { base: string; title: string; body: string };

async function publishTarget(ctx: ToolContext, input: PublishInput) {
  const repo = repoSlug.parse(input.repo);
  const branch = featureBranch.parse(input.branch);
  const sha = commitSha.parse(input.sha);
  const token = await tokenFor(ctx.session.auth.current!.principalId);
  const meta = await github<{ default_branch: string; permissions?: { push?: boolean } }>(
    ctx, repo, token, "",
  );
  if (!meta.default_branch || !meta.permissions?.push) throw new Error("GitHub push access required.");
  if (branch.toLowerCase() === meta.default_branch.toLowerCase()) {
    throw new Error("Cannot publish the default branch. Use a feature branch.");
  }
  return { repo, branch, sha, token };
}

export async function openDraftPr(ctx: ToolContext, input: DraftInput) {
  const { repo, branch, sha, token } = await publishTarget(ctx, input);
  const base = branchName.parse(input.base);
  if (base === branch) throw new Error("Choose a different base branch.");
  const head = await github<{ object: { sha: string } }>(
    ctx, repo, token, `/git/ref/heads/${branch}`,
  );
  if (head.object.sha !== sha) throw new Error("Remote branch changed. Review the new HEAD first.");
  const pr = await github<{ html_url: string; number: number }>(ctx, repo, token, "/pulls", {
    head: branch, base, title: input.title, body: input.body, draft: true,
  });
  return {
    status: "ok", repo, branch, sha, number: pr.number, url: pr.html_url,
    handoff: {
      summary: `Opened a draft pull request in ${repo}.`,
      pullRequest: { number: pr.number, url: pr.html_url, title: input.title, draft: true },
    },
  };
}

export async function pushRepo(ctx: ToolContext, sandbox: Sandbox, dir: string, input: PublishInput) {
  const { repo, branch, sha, token } = await publishTarget(ctx, input);
  return withFileLock(sandbox.name, async () => {
    // Do not trust origin, push options, hooks or URL rewrites from the
    // worktree. Push just the approved object from a clean bare repository.
    const head = await sandbox.runCommand({
      cmd: "git", cwd: dir, args: ["rev-parse", "--verify", "HEAD"], signal: ctx.abortSignal,
    });
    if (head.exitCode !== 0 || (await head.stdout()).trim() !== sha) {
      throw new Error("Local HEAD changed. Review the new commit before pushing.");
    }
    await runGit(ctx, sandbox, repo, token, "push", `
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
git init --quiet --bare --template= "$tmp"
GIT_ALTERNATE_OBJECT_DIRECTORIES="$2/.git/objects" git -C "$tmp" -c core.hooksPath=/dev/null push --no-verify -- "$1" "$3:refs/heads/$4"
`, [dir, sha, branch]);
    return { status: "ok", repo, branch, sha };
  });
}
