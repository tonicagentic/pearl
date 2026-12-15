import { defineTool } from "eve/tools";
import { z } from "zod";

import {
  isParallelApiConfigured,
  listParallelMonitors,
} from "@/lib/agent/parallel-api";
import { requirePrincipalUser } from "#lib/principal.js";

/** List active Parallel web monitors for the signed-in user. */
export default defineTool({
  deferred: true,
  description:
    "List active Parallel Web Monitors configured for this user (watching " +
    "prices, restocks, releases, or news on a schedule).",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error", error: "Sign in to view web monitors." };
    }
    if (!isParallelApiConfigured()) {
      return {
        status: "not_configured",
        error:
          "PARALLEL_API_KEY is not configured on this deploy. Provision Parallel from Vercel Marketplace to enable proactive web monitors.",
        monitors: [],
      };
    }
    try {
      const response = await listParallelMonitors();
      const all = response.monitors ?? response.items ?? [];
      const scoped = all.filter(
        (m) => !m.metadata?.userId || m.metadata.userId === auth.userId,
      );
      return {
        status: "ok",
        monitors: scoped.map((m) => ({
          id: m.monitor_id ?? m.id ?? "",
          query: m.query,
          cadence: m.cadence,
          status: m.status ?? "active",
          label: m.metadata?.label ?? null,
          createdAt: m.created_at ?? null,
        })),
      };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list Parallel web monitors.",
      };
    }
  },
});
