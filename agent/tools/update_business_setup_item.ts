import { defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import { upsertBusinessResource } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";

import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  description:
    "Update one setup checklist item in a Businesses hub (status/notes).",
  approval: once(),
  inputSchema: z.object({
    businessId: z.string().min(1),
    itemId: z.string().min(1),
    status: z.enum(["not_started", "in_progress", "done", "not_applicable"]),
    notes: z.string().optional(),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error" as const, error: "No signed-in user." };
    }
    try {
      const row = await withUserDb(auth.userId, async () =>
        upsertBusinessResource(input.businessId.trim(), "setup_item", {
          id: input.itemId.trim(),
          status: input.status,
          notes: input.notes ?? null,
        }),
      );
      if (!row) return { status: "error" as const, error: "Setup item not found." };
      return { status: "ok" as const, id: row.id };
    } catch (cause) {
      return {
        status: "error" as const,
        error: cause instanceof Error ? cause.message : "Could not update setup item.",
      };
    }
  },
});
