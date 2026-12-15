import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { archiveFeedPanel, deleteFeedPanel } from "@/lib/feed/panels";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

export default defineTool({
  deferred: true,
  approval: always(),
  description:
    "Archive or permanently delete a Feed Panel. Prefer archive unless the " +
    "user asks to delete forever.",
  inputSchema: z.object({
    panelId: z.string().min(1),
    permanent: z
      .boolean()
      .default(false)
      .describe("true = hard delete; false = archive (default)."),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("delete_feed_panel");
    }
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: auth.error };
    }

    if (input.permanent) {
      const ok = await deleteFeedPanel(auth.userId, input.panelId);
      if (!ok) return { success: false as const, error: "Panel not found." };
      return { success: true as const, deleted: true as const };
    }

    const archived = await archiveFeedPanel(auth.userId, input.panelId);
    if (!archived) {
      return { success: false as const, error: "Panel not found." };
    }
    return {
      success: true as const,
      archived: true as const,
      panelId: archived.id,
    };
  },
});
