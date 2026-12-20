import { defineTool } from "eve/tools";
import { z } from "zod";

import { loadBusinessHub } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";

import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  description:
    "List obligations for a Businesses hub, optionally filtered by status.",
  inputSchema: z.object({
    businessId: z.string().min(1),
    status: z.enum(["upcoming", "overdue", "filed", "not_applicable", "skipped"]).optional(),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error" as const, error: "No signed-in user.", obligations: [] as const };
    }
    try {
      const hub = await withUserDb(auth.userId, async () =>
        loadBusinessHub(input.businessId.trim()),
      );
      if (!hub) {
        return { status: "error" as const, error: "Business hub not found.", obligations: [] as const };
      }
      const obligations = input.status
        ? hub.obligations.filter((row) => row.status === input.status)
        : hub.obligations;
      return { status: "ok" as const, obligations };
    } catch (cause) {
      return {
        status: "error" as const,
        error: cause instanceof Error ? cause.message : "Could not list obligations.",
        obligations: [] as const,
      };
    }
  },
});
