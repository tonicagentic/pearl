import { defineDynamic, defineTool, type ToolContext } from "eve/tools";
import { z } from "zod";

import {
  getGithubFileContents,
  getGithubIssue,
  getGithubPullRequest,
  resolveGithubToken,
  searchGithubRepositories,
} from "@/lib/agent/github-api";
import { connectedToolAllowed, readConnectedAccount } from "../lib/connected-tools.ts";

const segment = z.string().trim().min(1).max(150).regex(/^(?!\.{1,2}$)[\w.-]+$/);
const repository = { owner: segment, repo: segment };

function read<T extends object>(ctx: ToolContext, run: (token: string) => Promise<T>) {
  return readConnectedAccount(ctx, "github", resolveGithubToken, run);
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
    description: "Read a text file in a GitHub repository at a branch, tag or commit. Path is relative to the repo root.",
    inputSchema: z.object({
      ...repository,
      path: z.string().min(1).max(1024).regex(/^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^/]+(?:\/[^/]+)*$/),
      ref: z.string().max(255).nullish(),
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
};

export default defineDynamic(async (ctx) =>
  await connectedToolAllowed(ctx, "github") ? tools : null,
);
