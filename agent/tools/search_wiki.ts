import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchWiki } from "@/lib/db/wiki";

import { requirePrincipalUser } from "#lib/principal.js";

/** Search wiki titles and bodies for the signed-in user. */
export default defineTool({
  deferred: true,
  description:
    "Search the user's Wiki by substring in titles and bodies. Returns " +
    "matching page ids, titles, and short snippets. Then use read_wiki_page.",
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to search the wiki for." };
    }

    const query = input.query.trim();
    if (!query) {
      return { error: "Pass a non-empty query." };
    }

    try {
      const hits = await searchWiki(auth.userId, query);
      return {
        hits: hits.map((hit) => ({
          id: hit.id,
          title: hit.title,
          snippet: hit.snippet,
          parentId: hit.parentId,
        })),
      };
    } catch (error) {
      return {
        error:
          error instanceof Error ? error.message : "Could not search the wiki.",
      };
    }
  },
  inputSchema: z.object({
    query: z.string(),
  }),
  outputSchema: z.object({
    error: z.string().optional(),
    hits: z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          snippet: z.string(),
          parentId: z.string().nullable(),
        }),
      )
      .optional(),
  }),
});
