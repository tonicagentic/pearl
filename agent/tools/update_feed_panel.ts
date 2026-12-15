import { defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import { updateFeedPanel } from "@/lib/feed/panels";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

export default defineTool({
  deferred: true,
  approval: once(),
  description:
    "Update an existing Feed Panel (title, json-render spec, interactive " +
    "state, pin). Use after the user Replies on a panel to iterate it.",
  inputSchema: z.object({
    panelId: z.string().min(1),
    title: z.string().min(1).max(120).optional(),
    subtitle: z.string().max(240).nullable().optional(),
    specJson: z.record(z.string(), z.unknown()).optional(),
    stateJson: z.record(z.string(), z.unknown()).optional(),
    dataSource: z
      .enum(["reminders", "goals", "spend_summary", "tasks", "custom_kv"])
      .nullable()
      .optional(),
    pinned: z.boolean().optional(),
    position: z.number().int().min(0).optional(),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("update_feed_panel");
    }
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: auth.error };
    }

    try {
      const panel = await updateFeedPanel(auth.userId, input.panelId, {
        title: input.title,
        subtitle: input.subtitle,
        specJson: input.specJson,
        stateJson: input.stateJson,
        dataSource: input.dataSource,
        pinned: input.pinned,
        position: input.position,
        chatId: ctx.session.id ?? null,
      });
      if (!panel) {
        return { success: false as const, error: "Panel not found." };
      }
      return {
        success: true as const,
        panelId: panel.id,
        title: panel.title,
        updatedAt: panel.updatedAt.toISOString(),
      };
    } catch (error) {
      return {
        success: false as const,
        error:
          error instanceof Error ? error.message : "Could not update panel.",
      };
    }
  },
});
