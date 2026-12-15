import { defineTool } from "eve/tools";
import { z } from "zod";

import { getWikiPage } from "@/lib/db/wiki";

import { requirePrincipalUser } from "#lib/principal.js";

const READ_CHAR_LIMIT = 12_000;

/** Read one wiki page's markdown. */
export default defineTool({
  deferred: true,
  description:
    "Read one Wiki page by id (from list_wiki_pages or search_wiki). " +
    "Returns title and markdown. Long pages are truncated with a pointer.",
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to read a wiki page for." };
    }

    try {
      const page = await getWikiPage(auth.userId, input.pageId.trim());
      if (!page) {
        return { error: "Wiki page not found. List or search first." };
      }

      const offset = Math.max(0, Math.floor(input.offset ?? 0));
      const slice = page.markdown.slice(offset, offset + READ_CHAR_LIMIT);
      const nextOffset =
        offset + slice.length < page.markdown.length
          ? offset + slice.length
          : null;

      return {
        id: page.id,
        parentId: page.parentId,
        title: page.title,
        markdown: slice,
        truncated: nextOffset !== null,
        nextOffset: nextOffset ?? undefined,
        version: page.version,
        updatedAt: page.updatedAt,
      };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not read the wiki page.",
      };
    }
  },
  inputSchema: z.object({
    pageId: z.string(),
    offset: z.number().optional(),
  }),
  outputSchema: z.object({
    error: z.string().optional(),
    id: z.string().optional(),
    parentId: z.string().nullable().optional(),
    title: z.string().optional(),
    markdown: z.string().optional(),
    truncated: z.boolean().optional(),
    nextOffset: z.number().optional(),
    version: z.number().optional(),
    updatedAt: z.string().optional(),
  }),
});
