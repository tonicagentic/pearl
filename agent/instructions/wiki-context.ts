import { defineDynamic, defineInstructions } from "eve/instructions";
import { and, desc, eq, isNull } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { user, wikiPage } from "@/lib/db/schema";
import { getOrCreateWikiDataKey } from "@/lib/db/wiki";
import { decryptWikiField, wikiMasterKeyConfigured } from "@/lib/crypto/wiki";

import { latestUserTextFromMessages } from "../lib/lane-tools.ts";
import { principalUserId } from "../lib/principal.ts";
import { briefTopics, indexLines } from "./lib/brief.ts";

const OUTLINE_CAP = 8;

async function recentTitles(userId: string) {
  // Match listWikiPages' signed-in, live-page scope, but never fetch bodies
  // or decrypt a whole tree to build a small index.
  const rows = await db
    .select({ id: wikiPage.id, title: wikiPage.titleCiphertext })
    .from(wikiPage)
    .innerJoin(user, eq(user.id, wikiPage.userId))
    .where(and(eq(user.id, userId), eq(user.isAnonymous, false), isNull(wikiPage.deletedAt)))
    .orderBy(desc(wikiPage.updatedAt))
    .limit(OUTLINE_CAP + 1);
  if (!rows.length) return [];
  const key = await getOrCreateWikiDataKey(userId);
  return indexLines(
    rows.map((row) => `- ${decryptWikiField(row.title, key)} (id: ${row.id})`),
    OUTLINE_CAP, "More pages: list_wiki_pages.",
  );
}

export default defineDynamic(async (ctx) => {
  const userId = principalUserId(ctx.session.auth.current);
  if (!userId || !wikiMasterKeyConfigured()) return null;
  if (!briefTopics(latestUserTextFromMessages(await ctx.messages())).wiki) return null;
  const lines = await ctx.memo(
    ["wiki-outline", userId, ctx.turn?.id ?? null],
    () => recentTitles(userId).catch(() => []),
  );
  if (!lines.length) return null;
  return defineInstructions({
    role: "system",
    content: [
      "Recent Wiki titles (turn start; search_wiki / read_wiki_page for details):",
      ...lines,
    ].join("\n"),
  });
});
