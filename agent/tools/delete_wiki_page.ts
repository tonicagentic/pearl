import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { softDeleteWikiPage } from "@/lib/db/wiki";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

import { requirePrincipalUser } from "#lib/principal.js";

/** Soft-delete a wiki page and its live subtree. Requires approval. */
export default defineTool({
  description:
    "Move a Wiki page (and its subpages) to trash. Requires approval. " +
    "Find the id with list_wiki_pages or search_wiki.",
  approval: always(),
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("delete_wiki_page");
    }

    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to delete a wiki page for." };
    }

    try {
      const ok = await softDeleteWikiPage(auth.userId, input.pageId.trim());
      if (!ok) {
        return { error: "Wiki page not found." };
      }
      return { deleted: true, pageId: input.pageId.trim() };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not delete the wiki page.",
      };
    }
  },
  inputSchema: z.object({
    pageId: z.string(),
  }),
  outputSchema: z.object({
    error: z.string().optional(),
    deleted: z.boolean().optional(),
    pageId: z.string().optional(),
  }),
});
