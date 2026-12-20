import { defineTool } from "eve/tools";
import { z } from "zod";

import { loadBusinessHub } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";

import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  description:
    "List contractor 1099 filing candidates with readiness state for a business hub.",
  inputSchema: z.object({
    businessId: z.string().min(1),
    includeUnderThreshold: z.boolean().default(false),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error" as const, error: "No signed-in user.", candidates: [] as const };
    }
    try {
      const hub = await withUserDb(auth.userId, async () =>
        loadBusinessHub(input.businessId.trim()),
      );
      if (!hub) {
        return { status: "error" as const, error: "Business hub not found.", candidates: [] as const };
      }
      const candidates = hub.payees
        .filter((row) => row.is1099Eligible)
        .filter((row) => input.includeUnderThreshold || row.readinessStatus !== "under_threshold")
        .map((row) => ({
          id: row.id,
          displayName: row.displayName,
          ytdPaid: row.ytdPaid,
          paymentCountYtd: row.paymentCountYtd,
          w9Status: row.w9Status,
          readinessStatus: row.readinessStatus,
          hasTin: row.hasTin,
        }));
      return {
        status: "ok" as const,
        taxYear: hub.contractorReadiness.taxYear,
        threshold: hub.contractorReadiness.threshold,
        candidates,
      };
    } catch (cause) {
      return {
        status: "error" as const,
        error: cause instanceof Error ? cause.message : "Could not list 1099 candidates.",
        candidates: [] as const,
      };
    }
  },
});
