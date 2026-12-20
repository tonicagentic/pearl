import { defineTool } from "eve/tools";
import { z } from "zod";

import { upsertBusinessResource } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";

import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  description:
    "Create or update a business payee/contractor record, including W-9 status and 1099 eligibility.",
  inputSchema: z.object({
    businessId: z.string().min(1),
    payeeId: z.string().optional(),
    entityId: z.string().optional(),
    contactId: z.string().optional(),
    displayName: z.string().min(1),
    legalName: z.string().optional(),
    email: z.string().optional(),
    kind: z.enum(["contractor", "vendor", "employee", "other"]).default("contractor"),
    tinType: z.enum(["ssn", "ein", "itin", "other"]).optional(),
    tinLast4: z.string().optional(),
    w9Status: z.enum(["missing", "requested", "received", "verified", "waived"]).default("missing"),
    w9DocumentId: z.string().optional(),
    onboardingStatus: z.enum(["onboarding", "active", "inactive"]).default("onboarding"),
    is1099Eligible: z.boolean().default(true),
    notes: z.string().optional(),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error" as const, error: "No signed-in user." };
    }
    try {
      const result = await withUserDb(auth.userId, async () =>
        upsertBusinessResource(input.businessId.trim(), "payee", {
          id: input.payeeId?.trim() || undefined,
          entityId: input.entityId?.trim() || undefined,
          contactId: input.contactId?.trim() || undefined,
          displayName: input.displayName.trim(),
          legalName: input.legalName?.trim() || null,
          email: input.email?.trim() || null,
          kind: input.kind,
          tinType: input.tinType,
          tinLast4: input.tinLast4?.trim() || null,
          w9Status: input.w9Status,
          w9DocumentId: input.w9DocumentId?.trim() || null,
          onboardingStatus: input.onboardingStatus,
          is1099Eligible: input.is1099Eligible,
          notes: input.notes ?? null,
        }),
      );
      if (!result) {
        return { status: "error" as const, error: "Could not save payee." };
      }
      return { status: "ok" as const, id: result.id };
    } catch (cause) {
      return {
        status: "error" as const,
        error: cause instanceof Error ? cause.message : "Could not save payee.",
      };
    }
  },
});
