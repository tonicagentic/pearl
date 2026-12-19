import { defineDynamic, defineTool, type ToolContext } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import {
  createGithubIssue,
  getGithubFileContents,
  getGithubIssue,
  getGithubPullRequest,
  getGithubRepository,
  resolveGithubToken,
  searchGithubRepositories,
} from "@/lib/agent/github-api";
import { formatApprovalPrompt } from "@/lib/chat/approval-brief";
import { connectedToolAllowed, readConnectedAccount } from "../lib/connected-tools.ts";

const segment = z.string().trim().min(1).max(150).regex(/^(?!\.{1,2}$)[\w.-]+$/);
const repository = { owner: segment, repo: segment };
const SENSITIVE_TEXT =
  /(api[_-]?key|secret|password|bearer\s+[a-z0-9._-]+|authorization:|private[_-]?key|xox[baprs]-|ghp_[a-z0-9]{20,}|glpat-[a-z0-9_-]+)/i;

function read<T extends object>(ctx: ToolContext, run: (token: string) => Promise<T>) {
  return readConnectedAccount(ctx, "github", resolveGithubToken, run);
}

function mentionsSensitiveText(value: string | null | undefined): boolean {
  return typeof value === "string" && SENSITIVE_TEXT.test(value);
}

const tools = {
  search_github_repositories: defineTool({
    deferred: true,
    description: "Search GitHub repositories visible to the signed-in user by name, owner or topic (GitHub search syntax).",
    inputSchema: z.object({
      query: z.string().trim().min(1).max(500),
      perPage: z.number().int().min(1).max(20).nullish(),
    }),
    execute: (input, ctx) => read(ctx, (token) => searchGithubRepositories(token, input)),
  }),
  get_github_file_contents: defineTool({
    deferred: true,
    description: "Read a text file in a GitHub repository at a branch, tag or commit. Path is relative to the repo root. Prefer bounded excerpts over full-file reads.",
    inputSchema: z.object({
      ...repository,
      path: z.string().min(1).max(1024).regex(/^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^/]+(?:\/[^/]+)*$/),
      ref: z.string().max(255).nullish(),
      startLine: z.number().int().min(1).nullish(),
      maxLines: z.number().int().min(10).max(2000).nullish(),
      maxChars: z.number().int().min(500).max(40000).nullish(),
    }),
    execute: (input, ctx) => read(ctx, async (token) => ({
      file: await getGithubFileContents(token, input),
    })),
  }),
  get_github_issue: defineTool({
    deferred: true,
    description: "Read a GitHub issue by owner, repository and issue number.",
    inputSchema: z.object({ ...repository, issueNumber: z.number().int().positive() }),
    execute: (input, ctx) => read(ctx, async (token) => ({
      issue: await getGithubIssue(token, input),
    })),
  }),
  get_github_pull_request: defineTool({
    deferred: true,
    description: "Read a GitHub pull request by owner, repository and PR number, including its merge and draft state.",
    inputSchema: z.object({ ...repository, pullNumber: z.number().int().positive() }),
    execute: (input, ctx) => read(ctx, async (token) => ({
      pull: await getGithubPullRequest(token, input),
    })),
  }),
  create_github_issue: defineTool({
    deferred: true,
    approval: {
      request: always(),
      prompt: ({ input }) =>
        formatApprovalPrompt({
          toolName: "create_github_issue",
          input: {
            owner: input.owner,
            repo: input.repo,
            title: input.title,
            summary:
              "Create a GitHub issue. Public repos are world-readable; do not include secrets or private data.",
          },
        }),
    },
    description:
      "Create a GitHub issue for the signed-in user. Always asks for approval, and blocks likely secrets for public repositories.",
    inputSchema: z.object({
      ...repository,
      title: z.string().trim().min(1).max(300),
      body: z.string().max(20_000).nullish(),
      labels: z.array(z.string().trim().min(1).max(100)).max(20).nullish(),
    }),
    execute: (input, ctx) =>
      read(ctx, async (token) => {
        const repo = await getGithubRepository(token, input);
        if (
          !repo.private &&
          (mentionsSensitiveText(input.title) || mentionsSensitiveText(input.body))
        ) {
          return {
            status: "blocked",
            error:
              "This looks like secret or credential content. Redact it before creating an issue in a public repository.",
            repository: repo.fullName,
          };
        }
        const issue = await createGithubIssue(token, input);
        return {
          status: "created",
          repository: repo.fullName,
          private: repo.private,
          issue,
        };
      }),
  }),
};

export default defineDynamic(async (ctx) =>
  await connectedToolAllowed(ctx, "github") ? tools : null,
);
