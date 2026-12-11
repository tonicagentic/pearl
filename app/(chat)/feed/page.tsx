import type { Metadata } from "next";

import { FeedHub } from "@/components/feed/feed-hub";
import {
  listActiveActionCards,
  refreshProactiveActionCards,
} from "@/lib/feed/action-cards";
import { listActiveFeedPanels } from "@/lib/feed/panels";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Feed",
};

export default async function FeedPage() {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);

  if (!viewer || setup.storageMode !== "database") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
          <p className="mx-auto max-w-3xl rounded-lg border bg-card p-4 text-sm text-muted-foreground">
            Sign in with durable storage configured to use Feed.
          </p>
        </div>
      </div>
    );
  }

  await refreshProactiveActionCards(viewer.id).catch(() => {});
  const [cards, panels] = await Promise.all([
    listActiveActionCards(viewer.id),
    listActiveFeedPanels(viewer.id),
  ]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <FeedHub
          initial={{
            cards: cards.map((card) => ({
              id: card.id,
              source: card.source,
              title: card.title,
              summary: card.summary,
              ctaLabel: card.ctaLabel,
              prompt: card.prompt,
              status: card.status,
              scheduledFor: card.scheduledFor?.toISOString() ?? null,
            })),
            panels: panels.map((panel) => ({
              id: panel.id,
              title: panel.title,
              subtitle: panel.subtitle,
              specJson: panel.specJson,
              stateJson: panel.stateJson,
              chatId: panel.chatId,
              pinned: panel.pinned,
            })),
          }}
        />
      </div>
    </div>
  );
}
