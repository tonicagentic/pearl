import { defineDynamic, defineTool, type ToolContext, type ToolDefinition } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { formatApprovalPrompt } from "@/lib/chat/approval-brief";
import { repoSlug } from "@/lib/coder/workspace-git";
import { codeScopeForTool } from "@/lib/coder/workspace";
import { shippingWorkspace, submitWorkspaceDeploy } from "@/lib/coder/workspace-shipping";
import { vercelTokenUnavailableMessage } from "@/lib/connections/grant-errors";
import { getVercelUserToken } from "@/lib/connections/tokens";
import { deploymentIdFromUrl, vercelDashboardUrl, vercelTitle } from "@/lib/watch/deploy";
import { buildApprovalCard, scrubSecrets } from "@/lib/workbench/approvals";
import { inlineCodeSession } from "../lib/code-connection.ts";
import { integrationAllowed } from "../lib/gate-integration.ts";
import { toolsAvailable } from "../lib/lane-state.ts";
import { deferredTools } from "../lib/tool-exposure.ts";
import { assertCodeAccess, codeModeEnabled } from "../lib/work-mode.ts";
import deploy, { readVercelProject, type DeployResult } from "../lib/coder/tools/deploy_vercel.ts";
import logs from "../lib/coder/tools/deployment_logs.ts";
import preflight from "../lib/coder/tools/ensure_ship_access.ts";
import listExpo from "../lib/coder/tools/list_expo_projects.ts";
import merge from "../lib/coder/tools/merge_pr.ts";
import pinExpo from "../lib/coder/tools/pin_expo_preview.ts";
import check from "../lib/coder/tools/preview_check.ts";
import publish, { previewExecutor, previewSchema } from "../lib/coder/tools/publish_dev_server.ts";
import handoff from "../lib/coder/tools/report_handoff.ts";
import env, { envCommandExecutor, envCommandSchema } from "../lib/coder/tools/run_with_env.ts";

type Provider = "github" | "vercel" | "expo";

async function authorize(ctx: ToolContext, provider: Provider) {
  if (!inlineCodeSession(ctx, provider)) throw new Error("Use a private, signed-in turn.");
  await assertCodeAccess(ctx, provider);
}

// Keep the original schemas, labels and policies. Never reuse a discovery-time
// grant: a call can resume after an approval or a change in account settings.
function guarded<I, O>(
  tool: Omit<ToolDefinition<I, O>, "execute"> & { execute(input: I, ctx: ToolContext): Promise<O> },
  provider: Provider,
  description = tool.description,
) {
  return defineTool<I, O>({
    ...tool, description, availableInSubagents: false,
    async execute(input, ctx) {
      await authorize(ctx, provider);
      return tool.execute(input, ctx);
    },
  });
}

const workingDirectory = z.string().trim().max(512)
  .refine(path => !path.startsWith("/") && !path.split("/").includes("..") && !/[\0\r\n]/.test(path))
  .nullish().describe("App directory relative to the checked-out repository. Defaults to its root.");
const repository = {
  owner: z.string().regex(/^[a-z0-9][a-z0-9-]{0,38}$/i),
  repo: z.string().regex(/^(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i).describe("Repository name only."),
};

const deploySchema = z.object({
  ...repository,
  target: z.enum(["preview", "production"]).default("preview"),
  workingDirectory,
});

const deployWorkspace = defineTool<z.infer<typeof deploySchema>, DeployResult>({
  description: deploy.description,
  approval: deploy.approval,
  label: deploy.label,
  toModelOutput: deploy.toModelOutput,
  availableInSubagents: false,
  inputSchema: deploySchema,
  async *execute(input, ctx) {
    await authorize(ctx, "github");
    await authorize(ctx, "vercel");
    const { owner, repo, target } = input;
    const title = vercelTitle(target);
    let token: string;
    try {
      token = await getVercelUserToken(ctx.session.auth.current!.principalId);
    } catch {
      yield {
        status: "error", target, title, state: "error",
        error: vercelTokenUnavailableMessage(),
      };
      return;
    }
    const workspace = await shippingWorkspace(ctx, `${owner}/${repo}`, input.workingDirectory);
    const project = await readVercelProject(workspace, workspace.cwd);
    const card = buildApprovalCard({
      action: target === "production" ? "production_deploy" : "preview_deploy",
      owner, repo, target,
    });
    const watch = {
      status: "ok" as const, target, title, ...project,
      cardSummary: card.summary, warnsPhoneApi: card.warnsPhoneApi,
    };
    yield {
      ...watch, url: null, deploymentId: null, state: "starting",
      dashboardUrl: vercelDashboardUrl(project), summary: "Starting deploy…",
    };
    const url = await submitWorkspaceDeploy(workspace, target, token, ctx.abortSignal);
    const deploymentId = deploymentIdFromUrl(url);
    yield {
      ...watch, url, deploymentId, state: "building",
      dashboardUrl: vercelDashboardUrl({ ...project, deploymentId, url }),
      summary: `Deploy started: ${url}`,
    };
  },
});

const envSchema = envCommandSchema.extend({
  repoFullName: repoSlug,
  workingDirectory,
  projectId: z.string().regex(/^[a-z0-9_-]+$/i).describe("Vercel project ID or name."),
  names: z.array(z.string().regex(/^[a-z_][a-z0-9_]*$/i)).min(1),
});
const runEnv = envCommandExecutor<z.infer<typeof envSchema>>(async (ctx, options, input) => {
  const workspace = await shippingWorkspace(ctx, input.repoFullName, input.workingDirectory);
  return workspace.run(options);
});
const runWithEnv = defineTool({
  availableInSubagents: false,
  description: env.description,
  inputSchema: envSchema,
  approval: {
    request: always(),
    prompt: ({ input }) => [
      formatApprovalPrompt({ toolName: "run_with_env", input }),
      scrubSecrets(`Checkout: ${input.repoFullName}/${input.workingDirectory || "."} · Project: ${input.projectId}`),
    ].join("\n"),
  },
  async execute(input, ctx) {
    await authorize(ctx, "github");
    await authorize(ctx, "vercel");
    const { scope } = await codeScopeForTool(ctx, input.repoFullName);
    if (scope) throw new Error("Project Code sessions cannot put Vercel secrets into their shared shell.");
    return runEnv(input, ctx);
  },
});

const publishPreview = guarded(defineTool({
  description: publish.description,
  inputSchema: previewSchema.extend({ repoFullName: repoSlug, workingDirectory }),
  approval: {
    request: always(),
    prompt: ({ input }) => formatApprovalPrompt({ toolName: "publish_dev_server", input }),
  },
  execute: previewExecutor((ctx, input) =>
    shippingWorkspace(ctx, input.repoFullName, input.workingDirectory)),
}), "github");

const ensureAccess = defineTool({
  availableInSubagents: false,
  description: "Check GitHub push access and optionally Vercel access before repo_checkout. Set checkVercel:false for GitHub-only work. Stop if blocked.",
  inputSchema: z.object({ ...repository, checkVercel: z.boolean().default(true) }),
  async execute(input, ctx) {
    await authorize(ctx, "github");
    if (input.checkVercel !== false) await authorize(ctx, "vercel");
    const result = await preflight.execute(input, ctx);
    return "status" in result && result.status === "ok"
      ? { ...result, nextStep: "Use repo_checkout, then repo_push and repo_draft_pr when ready." }
      : result;
  },
});

const githubTools = {
  ensure_ship_access: ensureAccess,
  publish_dev_server: publishPreview,
  merge_pr: guarded({
    ...merge,
    inputSchema: z.object({
      ...repository, pullNumber: z.number().int().positive(),
      sha: z.string().regex(/^[a-f0-9]{40}$/), title: z.string().nullish(),
    }),
  }, "github"),
  preview_check: guarded(check, "github"),
  report_handoff: guarded(handoff, "github",
    "Record the inline coding receipt once after verification: summary, repo, PR, files, preview and recording when available. Does not push, open a PR or deploy."),
};
const expoTools = {
  list_expo_projects: guarded(listExpo, "expo"),
  pin_expo_preview: guarded(pinExpo, "expo"),
};
const deploymentLogs = guarded(logs, "vercel");

const vercelTools = { deployment_logs: deploymentLogs };
const deployTools = { deploy_vercel: deployWorkspace, run_with_env: runWithEnv };
const direct = { github: githubTools, vercel: vercelTools, deploy: deployTools, expo: expoTools };
const deferred = {
  github: deferredTools(githubTools),
  vercel: deferredTools(vercelTools),
  deploy: deferredTools(deployTools),
  expo: deferredTools(expoTools),
};

export default defineDynamic(async (ctx) => {
  if (!inlineCodeSession(ctx) || !toolsAvailable()) return null;
  const allowed = async (provider: Provider) =>
    inlineCodeSession(ctx, provider) && await integrationAllowed(ctx, provider);
  const [github, vercel, expo] = await Promise.all([allowed("github"), allowed("vercel"), allowed("expo")]);
  if (!github && !vercel && !expo) return null;
  const tools = codeModeEnabled() ? direct : deferred;
  return {
    ...(github && tools.github),
    ...(vercel && tools.vercel),
    ...(github && vercel && tools.deploy),
    ...(expo && tools.expo),
  };
});
