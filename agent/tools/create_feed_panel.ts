import { defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import { createFeedPanel } from "@/lib/feed/panels";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

export default defineTool({
  deferred: true,
  approval: once(),
  description:
    "Create a live Feed Panel from a json-render spec (tracker, dashboard, " +
    "or mini-widget). Use when the user asks to put something on their Feed " +
    "(e.g. daily water tracker, monthly spend panel). Spec must match Pearl's " +
    "json-render catalog.",
  inputSchema: z.object({
    title: z.string().min(1).max(120),
    subtitle: z.string().max(240).optional(),
    specJson: z
      .record(z.string(), z.unknown())
      .describe("json-render catalog tree (root + elements)."),
    dataSource: z
      .enum(["reminders", "goals", "spend_summary", "tasks", "custom_kv"])
      .optional(),
    stateJson: z.record(z.string(), z.unknown()).optional(),
    pinned: z.boolean().optional(),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("create_feed_panel");
    }
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: auth.error };
    }

    try {
      const panel = await createFeedPanel(auth.userId, {
        title: input.title,
        subtitle: input.subtitle,
        specJson: input.specJson,
        dataSource: input.dataSource,
        stateJson: input.stateJson,
        pinned: input.pinned,
        chatId: ctx.session.id ?? null,
      });
      return {
        success: true as const,
        panelId: panel.id,
        title: panel.title,
        note: "Panel is on the Feed. The user can Reply to iterate it.",
      };
    } catch (error) {
      return {
        success: false as const,
        error:
          error instanceof Error ? error.message : "Could not create panel.",
      };
    }
  },
});
