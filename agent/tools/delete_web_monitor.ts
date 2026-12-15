import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import {
  deleteParallelMonitor,
  isParallelApiConfigured,
} from "@/lib/agent/parallel-api";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

/** Delete / cancel a Parallel web monitor by id. */
export default defineTool({
  deferred: true,
  description:
    "Delete (stop) an active Parallel Web Monitor by monitorId. Call " +
    "list_web_monitors first to find the id. Requires user approval.",
  approval: {
    request: always(),
    prompt: ({ input }) => `Stop Parallel Web Monitor (${input.monitorId})?`,
  },
  inputSchema: z.object({
    monitorId: z.string().min(1).describe("Monitor id from list_web_monitors."),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("delete_web_monitor");
    }
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error", error: "Sign in to delete a web monitor." };
    }
    if (!isParallelApiConfigured()) {
      return {
        status: "not_configured",
        error: "PARALLEL_API_KEY is not configured on this deploy.",
      };
    }
    try {
      const result = await deleteParallelMonitor(input.monitorId);
      return {
        status: "ok",
        deleted: result.deleted ?? true,
        monitorId: input.monitorId.trim(),
      };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not delete Parallel web monitor.",
      };
    }
  },
});
