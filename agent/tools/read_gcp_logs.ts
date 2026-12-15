import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { readGcpLogs } from "@/lib/agent/google-workspace-api";
import { gatedToolExport } from "#lib/gated-tool.js";
import { resolveConnectionToolToken } from "../lib/oauth-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Read recent Google Cloud Logging entries for a GCP project (read-only).",
  inputSchema: z.object({
    projectId: z.string().min(1).describe("GCP project ID."),
    filter: z
      .string()
      .nullish()
      .describe("Optional Cloud Logging filter expression."),
    pageSize: z.number().int().min(1).max(50).nullish(),
  }),
  async execute(input, ctx) {
    const auth = await resolveConnectionToolToken(
      "google-cloud",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const entries = await readGcpLogs(auth.token, {
        projectId: input.projectId,
        filter: input.filter,
        pageSize: input.pageSize,
      });
      return { status: "ok", entries };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not read Google Cloud logs.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (!process.env.GOOGLE_CLOUD_CONNECTOR?.trim()) return null;
  return gatedToolExport("google-cloud", tool)(ctx);
});
