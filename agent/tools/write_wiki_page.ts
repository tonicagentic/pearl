import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { createWikiPage, getWikiPage, saveWikiPage } from "@/lib/db/wiki";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

import { requirePrincipalUser } from "#lib/principal.js";

/**
 * Create or update a wiki page. Always requires human approval — these are
 * life/systems records.
 */
export default defineTool({
  description:
    "Create or update a Wiki page (life and systems documentation). " +
    "Pass title and markdown. To update, pass pageId from list_wiki_pages. " +
    "To nest a new page, pass parentId. Requires approval before writing.",
  approval: always(),
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("write_wiki_page");
    }

    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to write a wiki page for." };
    }

    const title = input.title?.trim() || "Untitled";
    const markdown = input.markdown ?? "";

    try {
      if (input.pageId?.trim()) {
        const existing = await getWikiPage(auth.userId, input.pageId.trim());
        if (!existing) {
          return { error: "Wiki page not found." };
        }
        const result = await saveWikiPage(auth.userId, existing.id, {
          title,
          markdown,
          expectedVersion: existing.version,
          actor: "agent",
          forceNewRevision: true,
        });
        if (!result.ok) {
          return {
            error:
              "Page changed while saving. Read it again, then retry the write.",
          };
        }
        return {
          id: result.page.id,
          title: result.page.title,
          parentId: result.page.parentId,
          version: result.page.version,
          created: false,
        };
      }

      const created = await createWikiPage(auth.userId, {
        title,
        markdown,
        parentId: input.parentId?.trim() || null,
        actor: "agent",
      });
      return {
        id: created.id,
        title: created.title,
        parentId: created.parentId,
        version: created.version,
        created: true,
      };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not write the wiki page.",
      };
    }
  },
  inputSchema: z.object({
    pageId: z.string().optional(),
    parentId: z.string().optional(),
    title: z.string().optional(),
    markdown: z.string(),
  }),
  outputSchema: z.object({
    error: z.string().optional(),
    id: z.string().optional(),
    title: z.string().optional(),
    parentId: z.string().nullable().optional(),
    version: z.number().optional(),
    created: z.boolean().optional(),
  }),
});
