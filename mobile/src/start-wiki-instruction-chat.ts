import { router } from "expo-router";

import { tabOwnedHref } from "@/src/tab-owned-href";

type StartWikiInstructionChatDeps = {
  readonly pageId: string;
  readonly title: string;
  readonly startNewChatWithMessage: (text: string) => void;
};

/** Start a Pearl chat grounded in one explicit Wiki instruction page. */
export function startWikiInstructionChat(
  deps: StartWikiInstructionChatDeps,
): void {
  const title = deps.title.trim() || "Untitled";
  deps.startNewChatWithMessage(
    `Use my wiki instruction “${title}” (page id: ${deps.pageId}). Read it with read_wiki_page, then help me follow it.`,
  );
  requestAnimationFrame(() => {
    router.navigate(tabOwnedHref("/") as never);
  });
}
