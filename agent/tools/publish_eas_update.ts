import { defineWorkflowTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { sleep } from "eve/workflow";
import { z } from "zod";

const sha = z.string().regex(/^[a-f0-9]{40}$/);

type PublishInput = {
  readonly repo: string;
  readonly branch: string;
  readonly sha: string;
  readonly appDir: string;
  readonly channel: "preview" | "production";
  readonly appId: string;
  readonly buildId: string;
  readonly method: "workflow" | "cli";
  readonly retry?: boolean;
  readonly sessionId: string;
  readonly auth: { readonly principalType?: string; readonly issuer?: string; readonly principalId?: string } | null;
};

async function startRelease(input: PublishInput) {
  "use step";
  const { requireCoderUserId } = await import("@/lib/coder/principal");
  const { startEasRelease } = await import("@/lib/coder/eas-publish");
  const auth = requireCoderUserId(input.auth);
  if ("error" in auth) return { status: "error" as const, error: auth.error, userId: "" };
  const result = await startEasRelease({ ...input, userId: auth.userId });
  return { ...result, userId: auth.userId };
}

async function readRelease(userId: string, runId: string, releaseId: string | null) {
  "use step";
  const { readWorkflowStatus } = await import("@/lib/coder/eas-publish");
  return readWorkflowStatus(userId, runId, releaseId);
}

export default defineWorkflowTool({
  description: "Publish one approved commit as an EAS Update. Uses the Expo workflow at that commit. The CLI fallback is a separate method and is not used after an uncertain workflow submission. Publishing does not install the update on a device.",
  inputSchema: z.object({
    repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
    branch: z.string().min(1).max(200),
    sha,
    appDir: z.string().regex(/^[A-Za-z0-9_./-]+$/).default("mobile"),
    channel: z.enum(["preview", "production"]),
    appId: z.string().min(1),
    buildId: z.string().min(1),
    method: z.enum(["workflow", "cli"]),
    retry: z.boolean().optional(),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) => input.method === "cli"
      ? `Publish ${input.sha.slice(0, 12)} to the ${input.channel} channel with the EAS CLI? This is separate from an Expo workflow.`
      : `Publish ${input.sha.slice(0, 12)} to the ${input.channel} channel with the Expo workflow?`,
  },
  async task(input, ctx) {
    "use workflow";
    if (!ctx.session.id) return { status: "error", error: "Use a private signed-in chat." };
    const started = await startRelease({
      ...input, sessionId: ctx.session.id, auth: ctx.session.auth.current ?? null,
    });
    const runId = "runId" in started && typeof started.runId === "string" ? started.runId : null;
    if (started.status !== "running" || !runId || !started.userId) return started;
    const releaseId = "releaseId" in started && typeof started.releaseId === "string" ? started.releaseId : null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await sleep("30s");
      const next = await readRelease(started.userId, runId, releaseId);
      if (next.status !== "running") return { ...next, published: next.status === "published", installed: false };
    }
    return {
      status: "unknown", published: false, installed: false, runId,
      error: "The workflow is still running. Check Expo before publishing again.",
    };
  },
});
