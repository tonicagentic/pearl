import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listGcpProjects } from "@/lib/agent/google-workspace-api";
import { gatedToolExport } from "#lib/gated-tool.js";
import { resolveConnectionToolToken } from "../lib/oauth-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "List Google Cloud Platform projects accessible to the signed-in user (read-only).",
  inputSchema: z.object({
    pageSize: z.number().int().min(1).max(50).nullish(),
  }),
  async execute(input, ctx) {
    const auth = await resolveConnectionToolToken(
      "google-cloud",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const projects = await listGcpProjects(auth.token, input.pageSize ?? 25);
      return { status: "ok", projects };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list Google Cloud projects.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (!process.env.GOOGLE_CLOUD_CONNECTOR?.trim()) return null;
  return gatedToolExport("google-cloud", tool)(ctx);
});
