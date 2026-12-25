import { randomUUID } from "node:crypto";
import type { NetworkPolicyRule, Sandbox } from "@vercel/sandbox";
import type { ToolContext } from "eve/tools";
import { z } from "zod";

import { withFileLock } from "@/lib/agent/file-mutex";
import { GitFailure, classifyGitFailure } from "@/lib/coder/git-errors";
import { CODER_BASELINE_NETWORK_POLICY } from "@/lib/coder/network-policy";
import { DEFAULT_BRANCH_NAMES } from "@/lib/workbench/ship-gates";

type GitContext = { readonly abortSignal?: AbortSignal };

export const repoSlug = z.string().max(140)
  .regex(/^[a-z0-9][a-z0-9-]{0,38}\/(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i)
  .toLowerCase().describe("GitHub owner/repo, not a URL.");

export const branchName = z.string().max(240)
  // OpenAPI patterns have no flags; spell out both ASCII cases.
  .regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$/)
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
  ctx: GitContext, sandbox: Sandbox, repo: string, token: string,
  action: "clone" | "fetch" | "push", script: string, args: string[],
) {
  const session = sandbox.currentSession();
  const service = action === "push" ? "git-receive-pack" : "git-upload-pack";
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
    try {
      await session.update({ networkPolicy }, { signal: ctx.abortSignal });
    } catch {
      ctx.abortSignal?.throwIfAborted();
      throw new GitFailure({
        code: "sandbox_runtime",
        message:
          "Could not open GitHub access for this repository. Reconnect GitHub and retry.",
      });
    }
    const result = await session.runCommand({
      cmd: "bash", args: ["-eu", "-c", script, "git", `https://github.com${path}`, ...args],
      env: {
        GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraHeader",
        GIT_CONFIG_VALUE_0: `x-pearl-git: ${marker}`,
      },
      timeoutMs: 180_000, signal: ctx.abortSignal,
    });
    if (result.exitCode !== 0) {
      const output = `${await result.stdout().catch(() => "")}\n${await result.stderr().catch(() => "")}`;
      throw new GitFailure(classifyGitFailure(action, output));
    }
    return (await result.stdout()).trim();
  } catch (error) {
    // SDK errors may include the policy request; never forward it to eve.
    ctx.abortSignal?.throwIfAborted();
    if (error instanceof GitFailure) throw error;
    const diagnostic =
      `${(error as Error | undefined)?.name ?? ""} ` +
      `${(error as Error | undefined)?.message ?? ""}`.trim();
    throw new GitFailure(classifyGitFailure(action, diagnostic));
  } finally {
    try {
      await session.update({ networkPolicy: baselinePolicy() });
    } catch {
      await sandbox.stop().catch(() => {});
      throw new Error("Could not restore the Code network policy. Reopen the workspace.");
    }
  }
}

export async function checkoutCommit(
  ctx: GitContext, sandbox: Sandbox, repo: string, dir: string, userId: string,
  branch: string, sha: string,
) {
  await checkoutRepo(ctx, sandbox, repo, dir, userId);
  await runGit(ctx, sandbox, repo, await tokenFor(userId), "fetch", `
git -C "$2" -c core.hooksPath=/dev/null fetch --quiet --no-tags -- "$1" "+refs/heads/$3:refs/remotes/pearl/$3"
git -C "$2" -c core.hooksPath=/dev/null checkout --quiet --detach "$4"
test "$(git -C "$2" rev-parse HEAD)" = "$4"
`, [dir, branch, sha]);
}

export async function checkoutRepo(
  ctx: GitContext, sandbox: Sandbox, repo: string, dir: string, userId: string,
  ref?: string,
) {
  // Stage beside the destination. Cancellation must not leave a partial tree
  // at the checkout path or overwrite work from another concurrent opener.
  await runGit(ctx, sandbox, repo, await tokenFor(userId), "clone", `
tmp=$(mktemp -d "$2.checkout.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
if [ -n "\${3:-}" ]; then
  git -c core.hooksPath=/dev/null clone --quiet --template= --branch "$3" -- "$1" "$tmp"
  test "$(git -C "$tmp" symbolic-ref HEAD)" = "refs/heads/$3"
else
  git -c core.hooksPath=/dev/null clone --quiet -- "$1" "$tmp"
fi
git -C "$tmp" config user.name Pearl
git -C "$tmp" config user.email pearl@pearl.invalid
mv -Tn -- "$tmp" "$2"
`, ref === undefined ? [dir] : [dir, branchName.parse(ref)]);
}

async function github<T>(ctx: GitContext, repo: string, token: string, path: string, body?: object) {
  const response = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method: body ? "POST" : "GET",
    redirect: "error", cache: "no-store",
    signal: ctx.abortSignal
      ? AbortSignal.any([ctx.abortSignal, AbortSignal.timeout(20_000)])
      : AbortSignal.timeout(20_000),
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
type DraftInput = PublishInput & { base: string; title: string; body: string; draft?: boolean };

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
  const owner = repo.slice(0, repo.indexOf("/"));
  const open = await github<unknown>(
    ctx, repo, token, `/pulls?head=${encodeURIComponent(`${owner}:${branch}`)}&state=open`,
  );
  const existing = Array.isArray(open) ? open.find((item) => item && typeof item === "object") as {
    html_url?: string; number?: number; draft?: boolean; head?: { sha?: string }; title?: string;
  } | undefined : undefined;
  if (existing?.number && existing.html_url) {
    if (existing.head?.sha !== sha) {
      throw new Error("A pull request already exists at a different commit. Review it before opening another.");
    }
    return {
      status: "ok", repo, branch, sha, number: existing.number, url: existing.html_url,
      handoff: {
        summary: `Found the existing pull request in ${repo}.`,
        pullRequest: {
          number: existing.number, url: existing.html_url,
          title: existing.title || input.title, draft: existing.draft !== false,
        },
      },
    };
  }
  const draft = input.draft !== false;
  const pr = await github<{ html_url: string; number: number }>(ctx, repo, token, "/pulls", {
    head: branch, base, title: input.title, body: input.body, draft,
  });
  return {
    status: "ok", repo, branch, sha, number: pr.number, url: pr.html_url,
    handoff: {
      summary: draft ? `Opened a draft pull request in ${repo}.` : `Opened a pull request in ${repo}.`,
      pullRequest: { number: pr.number, url: pr.html_url, title: input.title, draft },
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

export type RepoSyncParse =
  | { readonly status: "ok"; readonly sha: string }
  | { readonly status: "conflict"; readonly paths: readonly string[] }
  | { readonly status: "dirty" }
  | { readonly status: "diverged" }
  | { readonly status: "error"; readonly error: string };

/** Read the status line from a sync script. Paths after a conflict are unmerged files. */
export function parseSyncOutput(stdout: string): RepoSyncParse {
  const lines = stdout.split("\n").map((line) => line.trim()).filter(Boolean);
  const marker = lines.findIndex((line) => line.startsWith("PEARL_SYNC "));
  if (marker < 0) return { status: "error", error: "Git sync did not report a result." };
  const head = lines[marker] ?? "";
  if (head === "PEARL_SYNC dirty") return { status: "dirty" };
  if (head === "PEARL_SYNC diverged") return { status: "diverged" };
  if (head === "PEARL_SYNC failed") {
    return { status: "error", error: "Git merge failed before producing a commit." };
  }
  if (head.startsWith("PEARL_SYNC clean ")) {
    const sha = head.slice("PEARL_SYNC clean ".length).trim();
    if (!/^[0-9a-f]{40}$/.test(sha)) {
      return { status: "error", error: "Git sync returned an unexpected commit." };
    }
    return { status: "ok", sha };
  }
  if (head === "PEARL_SYNC conflict") {
    const paths = lines.slice(marker + 1).filter((line) => !line.startsWith("PEARL_SYNC "));
    if (paths.length === 0) {
      return { status: "error", error: "Git merge failed before producing a commit." };
    }
    return { status: "conflict", paths };
  }
  return { status: "error", error: "Git sync returned an unexpected result." };
}

type SyncInput = { repo: string; branch: string; base: string };

/**
 * Fetch the feature branch and its base, then merge the base locally.
 * A conflict stays in the worktree so the caller can edit it. Nothing is pushed.
 */
export async function syncRepo(
  ctx: ToolContext, sandbox: Sandbox, dir: string, input: SyncInput,
) {
  const repo = repoSlug.parse(input.repo);
  const branch = featureBranch.parse(input.branch);
  const base = branchName.parse(input.base);
  if (base.toLowerCase() === branch.toLowerCase()) {
    throw new Error("Choose a different base branch.");
  }
  const token = await tokenFor(ctx.session.auth.current!.principalId);
  return withFileLock(sandbox.name, async () => {
    const stdout = await runGit(ctx, sandbox, repo, token, "fetch", `
dir=$2
branch=$3
base=$4
export GIT_AUTHOR_NAME=Pearl GIT_AUTHOR_EMAIL=pearl@pearl.invalid
export GIT_COMMITTER_NAME=Pearl GIT_COMMITTER_EMAIL=pearl@pearl.invalid
if [ -n "$(git -C "$dir" status --porcelain)" ]; then
  printf 'PEARL_SYNC dirty\\n'
  exit 0
fi
git -C "$dir" -c core.hooksPath=/dev/null fetch --quiet --no-tags -- "$1" \\
  "+refs/heads/\${branch}:refs/remotes/pearl/\${branch}" \\
  "+refs/heads/\${base}:refs/remotes/pearl/\${base}"
if git -C "$dir" show-ref --verify --quiet "refs/heads/$branch"; then
  git -C "$dir" -c core.hooksPath=/dev/null checkout --quiet "$branch"
  if git -C "$dir" merge-base --is-ancestor HEAD "refs/remotes/pearl/$branch"; then
    git -C "$dir" -c core.hooksPath=/dev/null merge --ff-only --quiet "refs/remotes/pearl/$branch"
  elif ! git -C "$dir" merge-base --is-ancestor "refs/remotes/pearl/$branch" HEAD; then
    printf 'PEARL_SYNC diverged\\n'
    exit 0
  fi
else
  git -C "$dir" -c core.hooksPath=/dev/null checkout --quiet -b "$branch" "refs/remotes/pearl/$branch"
fi
if git -C "$dir" -c core.hooksPath=/dev/null merge --no-edit --quiet "refs/remotes/pearl/$base"; then
  printf 'PEARL_SYNC clean %s\\n' "$(git -C "$dir" rev-parse HEAD)"
  exit 0
fi
paths=$(git -C "$dir" diff --name-only --diff-filter=U)
if [ -z "$paths" ]; then
  git -C "$dir" merge --abort || true
  printf 'PEARL_SYNC failed\\n'
  exit 0
fi
printf 'PEARL_SYNC conflict\\n'
printf '%s\\n' "$paths"
`, [dir, branch, base]);
    const parsed = parseSyncOutput(stdout);
    if (parsed.status === "ok") {
      return { status: "ok" as const, repo, branch, base, sha: parsed.sha };
    }
    if (parsed.status === "conflict") {
      return {
        status: "conflict" as const,
        repo,
        branch,
        base,
        paths: [...parsed.paths],
        error: "Merge stopped with conflicts. Edit the listed files, test, commit, and push the feature branch. Nothing was pushed.",
      };
    }
    if (parsed.status === "dirty") {
      return {
        status: "error" as const,
        error: "The checkout has uncommitted changes. Commit or discard them before repo_sync.",
      };
    }
    if (parsed.status === "diverged") {
      return {
        status: "error" as const,
        error: "The local feature branch diverged from GitHub. Inspect it before syncing. Nothing was reset or pushed.",
      };
    }
    return { status: "error" as const, error: parsed.error };
  });
}
