import { defineDynamic, defineTool, type ToolContext } from "eve/tools";
import { z } from "zod";

import {
  getVercelDeployment,
  getVercelProject,
  listVercelDeployments,
  listVercelProjectDomains,
  listVercelProjects,
  listVercelTeams,
  resolveVercelToken,
} from "@/lib/agent/vercel-api";
import { connectedToolAllowed, readConnectedAccount } from "../lib/connected-tools.ts";

const id = z.string().trim().min(1).max(200).regex(/^[\w-]+$/);
const teamId = id.nullish().describe("From list_vercel_teams. Omit for the personal account.");
const project = z.object({ projectId: id, teamId });

function read<T extends object>(ctx: ToolContext, run: (token: string) => Promise<T>) {
  return readConnectedAccount(ctx, "vercel", resolveVercelToken, run);
}

const tools = {
  list_vercel_teams: defineTool({
    deferred: true,
    description: "List Vercel teams and username for the connected account.",
    inputSchema: z.object({}),
    execute: (_, ctx) => read(ctx, listVercelTeams),
  }),
  list_vercel_projects: defineTool({
    deferred: true,
    description: "List Vercel projects for a team or the personal account. Use list_vercel_teams if unsure.",
    inputSchema: z.object({ teamId, limit: z.number().int().min(1).max(50).nullish() }),
    execute: (input, ctx) => read(ctx, (token) => listVercelProjects(token, input)),
  }),
  get_vercel_project: defineTool({
    deferred: true,
    description: "Read one Vercel project by ID.",
    inputSchema: project,
    execute: (input, ctx) => read(ctx, async (token) => {
      const { id, name, framework, updatedAt, link } = await getVercelProject(token, input);
      const repo = z.object({
        type: z.string().optional(),
        org: z.string().optional(),
        repo: z.string().optional(),
      }).safeParse(link);
      return { project: { id, name, framework, updatedAt, link: repo.data ?? null } };
    }),
  }),
  list_vercel_deployments: defineTool({
    deferred: true,
    description: "List recent Vercel deployments and status for a project.",
    inputSchema: project.extend({ limit: z.number().int().min(1).max(20).nullish() }),
    execute: (input, ctx) => read(ctx, async (token) => ({
      deployments: await listVercelDeployments(token, input),
    })),
  }),
  get_vercel_deployment: defineTool({
    deferred: true,
    description: "Read a Vercel deployment's status, target and URL by deployment ID.",
    inputSchema: z.object({ deploymentId: id, teamId }),
    execute: (input, ctx) => read(ctx, async (token) => ({
      deployment: await getVercelDeployment(token, input),
    })),
  }),
  list_vercel_project_domains: defineTool({
    deferred: true,
    description: "List domains and verification status for a Vercel project.",
    inputSchema: project,
    execute: (input, ctx) => read(ctx, async (token) => {
      const domains = await listVercelProjectDomains(token, input);
      return { domains: domains.slice(0, 50), truncated: domains.length > 50 };
    }),
  }),
};

export default defineDynamic(async (ctx) =>
  await connectedToolAllowed(ctx, "vercel") ? tools : null,
);
