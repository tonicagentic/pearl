import { defineTool } from "eve/tools";
import { z } from "zod";

import { loadBusinessHub } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";

import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  description:
    "List payees/contractors for a business hub, optionally filtered by W-9 or readiness status.",
  inputSchema: z.object({
    businessId: z.string().min(1),
    w9Status: z.enum(["missing", "requested", "received", "verified", "waived"]).optional(),
    readinessStatus: z.enum(["ready", "missing_w9", "missing_tin", "under_threshold", "not_eligible"]).optional(),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error" as const, error: "No signed-in user.", payees: [] as const };
    }
    try {
      const hub = await withUserDb(auth.userId, async () =>
        loadBusinessHub(input.businessId.trim()),
      );
      if (!hub) {
        return { status: "error" as const, error: "Business hub not found.", payees: [] as const };
      }
      const payees = hub.payees
        .filter((row) => !input.w9Status || row.w9Status === input.w9Status)
        .filter((row) => !input.readinessStatus || row.readinessStatus === input.readinessStatus);
      return {
        status: "ok" as const,
        payees,
        contractorReadiness: hub.contractorReadiness,
      };
    } catch (cause) {
      return {
        status: "error" as const,
        error: cause instanceof Error ? cause.message : "Could not list payees.",
        payees: [] as const,
      };
    }
  },
});
