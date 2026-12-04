import { defineDynamic, defineInstructions } from "eve/instructions";

import { listWikiPages } from "@/lib/db/wiki";
import { wikiMasterKeyConfigured } from "@/lib/crypto/wiki";

import { requirePrincipalUser } from "../lib/principal.ts";

const OUTLINE_CAP = 40;

/**
 * When the user has Wiki pages, inject a short outline so the agent knows
 * documentation exists. Bodies stay behind read_wiki_page / search_wiki.
 */
export default defineDynamic(async (ctx) => {
  if (!wikiMasterKeyConfigured()) {
    return null;
  }

  const auth = await requirePrincipalUser(ctx.session.auth.current);
  if ("error" in auth) {
    return null;
  }

  const pages = await ctx.memo("wiki-outline", () =>
    listWikiPages(auth.userId).catch(() => []),
  );

  if (pages.length === 0) {
    return null;
  }

  const listed = pages.slice(0, OUTLINE_CAP);
  const lines = listed.map((page) => {
    const nest = page.parentId ? "  (nested)" : "";
    return `- ${page.title}${nest} (id: ${page.id})`;
  });
  const more =
    pages.length > OUTLINE_CAP
      ? `\n…and ${pages.length - OUTLINE_CAP} more (use list_wiki_pages).`
      : "";

  return defineInstructions({
    role: "system",
    content: [
      "Wiki: the user's durable documentation for how their life and systems",
      "are set up (configs, procedures, accounts of record). Prefer the Wiki",
      "over guessing. Use search_wiki / read_wiki_page for bodies;",
      "write_wiki_page only when they ask.",
      "",
      "Outline:",
      ...lines,
      more,
    ]
      .filter(Boolean)
      .join("\n"),
  });
});
