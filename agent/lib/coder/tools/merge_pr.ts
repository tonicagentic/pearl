import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { formatApprovalPrompt } from "@/lib/chat/approval-brief";
import { requireCoderUserId } from "@/lib/coder/principal";

/**
 * Squash-merge a pull request through the authenticated git__gh path by
 * shelling `gh pr merge` inside the coder sandbox. Relies on the git
 * extension's credential lease when the model uses git__gh; this tool runs
 * `gh` via bash after requiring a signed-in user, and instructs the model to
 * prefer git__gh for auth — we invoke gh through the sandbox with the
 * extension's execute path when available.
 *
 * Practical approach: call `gh pr merge` via sandbox bash and require that
 * GH credentials were already leased by a prior git__gh use in-session, OR
 * use the Connect user token through the GitHub API from the app runtime so
 * the token never enters the sandbox.
 */
import { githubPushDeniedMessage } from "@/lib/connections/grant-errors";
import { getGithubUserToken } from "@/lib/connections/tokens";
import { mergeBlocker, summarizeChecks } from "@/lib/coder/github-checks";

export default defineTool({
  approval: {
    request: always(),
    prompt: ({ input }) =>
      formatApprovalPrompt({
        toolName: "merge_pr",
        input: {
          owner: input.owner,
          repo: input.repo,
          pullNumber: input.pullNumber,
          ...(input.title != null ? { title: input.title } : {}),
        },
      }),
  },
  description:
    "Squash-merge a pull request for the signed-in user. Only merge when " +
    "checks are green. Always needs approval. The card must name owner/repo " +
    "and the PR number/title. No force or admin override.",
  inputSchema: z.object({
    owner: z.string().min(1).describe("GitHub owner (user or org)."),
    repo: z.string().min(1).describe("Repository name."),
    pullNumber: z.number().int().positive().describe("Pull request number."),
    sha: z.string().regex(/^[a-f0-9]{40}$/).describe("Approved head commit."),
    title: z
      .string()
      .nullish()
      .describe("PR title for the approval summary."),
  }),
  async execute(input, ctx) {
    const auth = requireCoderUserId(ctx.session.auth.current);
    if ("error" in auth) return { status: "error", error: auth.error };

    let token: string;
    try {
      token = await getGithubUserToken(auth.userId);
    } catch {
      return {
        status: "error",
        error: githubPushDeniedMessage(input.owner),
      };
    }

    const repoFull = `${input.owner}/${input.repo}`;
    const prMeta = await githubJson<{
      title: string;
      mergeable_state?: string;
      draft?: boolean;
      html_url: string;
      head: { sha: string };
    }>(token, `/repos/${repoFull}/pulls/${input.pullNumber}`);
    const [status, runs] = await Promise.all([
      githubJson<{ state?: string }>(token, `/repos/${repoFull}/commits/${prMeta.head.sha}/status`),
      githubJson<{ check_runs?: Parameters<typeof summarizeChecks>[0]["runs"] }>(
        token, `/repos/${repoFull}/commits/${prMeta.head.sha}/check-runs?per_page=100`,
      ),
    ]);
    const summary = summarizeChecks({
      sha: prMeta.head.sha,
      draft: prMeta.draft,
      mergeable: prMeta.mergeable_state,
      status: status.state,
      runs: runs.check_runs,
    });
    const blocked = mergeBlocker(summary, input.sha);
    if (blocked) return { status: "error", error: blocked };

    const merged = await githubJson<{
      merged?: boolean;
      message?: string;
      sha?: string;
    }>(token, `/repos/${repoFull}/pulls/${input.pullNumber}/merge`, {
      method: "PUT",
      body: JSON.stringify({
        merge_method: "squash",
        commit_title: input.title?.trim() || prMeta.title,
      }),
    });

    if (!merged.merged) {
      return {
        status: "error",
        error: merged.message ?? "GitHub refused the squash merge.",
      };
    }

    return {
      status: "ok",
      url: prMeta.html_url,
      sha: merged.sha,
      title: prMeta.title,
      repo: repoFull,
      pullNumber: input.pullNumber,
    };
  },
});

async function githubJson<T>(
  token: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "pearl-coder",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(
      `GitHub ${init?.method ?? "GET"} ${path} → ${res.status}: ${body.slice(0, 400)}`,
    );
  }
  return (await res.json()) as T;
}
