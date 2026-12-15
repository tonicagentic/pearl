import { defineTool } from "eve/tools";
import { z } from "zod";

import { listWikiPages } from "@/lib/db/wiki";

import { requirePrincipalUser } from "#lib/principal.js";

/** List the user's wiki outline (titles only — no bodies). */
export default defineTool({
  deferred: true,
  description:
    "List the user's Wiki pages as a nested outline (id, parent, title, " +
    "updated time). Bodies stay out — use read_wiki_page or search_wiki. " +
    "The Wiki documents how the user's life and systems are set up.",
  async execute(_input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to list wiki pages for." };
    }

    try {
      const pages = await listWikiPages(auth.userId);
      return {
        pages: pages.map((page) => ({
          id: page.id,
          parentId: page.parentId,
          title: page.title,
          updatedAt: page.updatedAt,
        })),
      };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not list wiki pages.",
      };
    }
  },
  inputSchema: z.object({}),
  outputSchema: z.object({
    error: z.string().optional(),
    pages: z
      .array(
        z.object({
          id: z.string(),
          parentId: z.string().nullable(),
          title: z.string(),
          updatedAt: z.string(),
        }),
      )
      .optional(),
  }),
});
