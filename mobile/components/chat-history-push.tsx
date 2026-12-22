import { router } from "expo-router";

import type { ProjectEntryFrom } from "@/src/overview-ui";
import { tabOwnedHref } from "@/src/tab-owned-href";

export type RevealChatThreadOptions = {
  /** When set, /chat Back returns to this project and hides the history control. */
  readonly returnProjectId?: string;
  readonly entryFrom?: ProjectEntryFrom;
};

/**
 * Reveal the selected thread on Home's single mounted chat surface.
 */
export function revealChatThread(options?: RevealChatThreadOptions) {
  void options;
  router.navigate(tabOwnedHref("/") as never);
}
