import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { loadBusinessHub, upsertBusinessResource } from "@/lib/business/hubs";
import { createIssue, listAreas } from "@/lib/db/issues";
import { withUserDb } from "@/lib/finance/db";

import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  description:
    "Create an issue task from a Businesses obligation and link it back to the obligation.",
  approval: always(),
  inputSchema: z.object({
    businessId: z.string().min(1),
    obligationId: z.string().min(1),
    areaId: z.string().optional(),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error" as const, error: "No signed-in user." };
    }
    try {
      const hub = await withUserDb(auth.userId, async () =>
        loadBusinessHub(input.businessId.trim()),
      );
      if (!hub) return { status: "error" as const, error: "Business hub not found." };
      const obligation = hub.obligations.find((row) => row.id === input.obligationId.trim());
      if (!obligation) return { status: "error" as const, error: "Obligation not found." };

      const areas = await listAreas(auth.userId);
      const fallbackArea = areas.find((row) => row.name.toLowerCase() === "finances") ?? areas[0];
      const areaId = input.areaId?.trim() || fallbackArea?.id;
      if (!areaId) return { status: "error" as const, error: "No area available for task creation." };

      const issue = await createIssue(auth.userId, {
        title: `${hub.primary.name}: ${obligation.title}`,
        description: `${obligation.jurisdiction} filing due ${obligation.dueDate}`,
        areaId,
        dueDate: obligation.dueDate,
      });

      await withUserDb(auth.userId, async () =>
        upsertBusinessResource(input.businessId.trim(), "obligation", {
          id: obligation.id,
          title: obligation.title,
          kind: obligation.kind,
          jurisdiction: obligation.jurisdiction,
          dueDate: obligation.dueDate,
          recurrence: obligation.recurrence,
          status: obligation.status,
          proofDocumentId: obligation.proofDocumentId,
          linkedIssueId: issue.id,
        }),
      );

      return { status: "ok" as const, issueId: issue.id, obligationId: obligation.id };
    } catch (cause) {
      return {
        status: "error" as const,
        error: cause instanceof Error ? cause.message : "Could not create task from obligation.",
      };
    }
  },
});
