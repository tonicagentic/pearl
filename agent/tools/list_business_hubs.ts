import { defineTool } from "eve/tools";
import { z } from "zod";

import { listBusinessHubs } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";

import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  description:
    "List the user's Businesses hubs (primary entities) with setup progress, " +
    "related-entity count, and nearest due date.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error" as const, error: "No signed-in user.", hubs: [] as const };
    }
    try {
      const hubs = await withUserDb(auth.userId, async () => listBusinessHubs());
      return { status: "ok" as const, hubs };
    } catch (cause) {
      return {
        status: "error" as const,
        error: cause instanceof Error ? cause.message : "Could not list business hubs.",
        hubs: [] as const,
      };
    }
  },
});
