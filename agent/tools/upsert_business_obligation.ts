import { defineTool } from "eve/tools";
import { z } from "zod";

import { upsertBusinessResource } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";

import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  description:
    "Create or update a Businesses obligation (due date, status, kind, proof document, and notes).",
  inputSchema: z.object({
    businessId: z.string().min(1),
    obligationId: z.string().optional(),
    entityId: z.string().optional(),
    title: z.string().min(1),
    kind: z.string().min(1),
    jurisdiction: z.string().min(1),
    dueDate: z.string().min(10),
    recurrence: z.enum(["one_time", "annual", "quarterly", "monthly"]).default("one_time"),
    status: z.enum(["upcoming", "filed", "overdue", "not_applicable", "skipped"]).default("upcoming"),
    notes: z.string().optional(),
    proofDocumentId: z.string().optional(),
    linkedIssueId: z.string().optional(),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error" as const, error: "No signed-in user." };
    }
    try {
      const result = await withUserDb(auth.userId, async () =>
        upsertBusinessResource(input.businessId.trim(), "obligation", {
          id: input.obligationId?.trim() || undefined,
          entityId: input.entityId?.trim() || undefined,
          title: input.title,
          kind: input.kind,
          jurisdiction: input.jurisdiction,
          dueDate: input.dueDate,
          recurrence: input.recurrence,
          status: input.status,
          notes: input.notes ?? null,
          proofDocumentId: input.proofDocumentId?.trim() || null,
          linkedIssueId: input.linkedIssueId?.trim() || null,
        }),
      );
      if (!result) return { status: "error" as const, error: "Could not save obligation." };
      return { status: "ok" as const, id: result.id };
    } catch (cause) {
      return {
        status: "error" as const,
        error: cause instanceof Error ? cause.message : "Could not save obligation.",
      };
    }
  },
});
