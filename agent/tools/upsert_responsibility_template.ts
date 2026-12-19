import { defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import { saveTemplate } from "@/lib/db/responsibilities";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

export default defineTool({
  deferred: true,
  approval: once(),
  description:
    "Create or update a responsibility template and checklist items. Always asks for approval.",
  inputSchema: z.object({
    templateId: z.string().nullish(),
    name: z.string().trim().min(1).max(140),
    items: z
      .array(
        z.object({
          id: z.string().optional(),
          title: z.string().trim().min(1).max(300),
          notes: z.string().max(2_000).nullish(),
        }),
      )
      .max(120)
      .optional(),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) return planModeBlocked("upsert_responsibility_template");
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to save a responsibility template." };
    }
    try {
      const saved = await saveTemplate(auth.userId, {
        id: input.templateId ?? undefined,
        name: input.name,
        items: input.items?.map((item) => ({
          id: item.id,
          title: item.title,
          notes: item.notes ?? null,
        })),
      });
      return { id: saved.id, name: saved.name, itemCount: saved.items.length };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not save that responsibility template.",
      };
    }
  },
});
