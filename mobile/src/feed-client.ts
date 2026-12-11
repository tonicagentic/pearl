import { authedJson } from "./http";

export type FeedCardDto = {
  readonly id: string;
  readonly source: string;
  readonly title: string;
  readonly summary: string | null;
  readonly ctaLabel: string;
  readonly prompt: string;
  readonly payloadJson: Record<string, unknown> | null;
  readonly status: string;
  readonly scheduledFor: string | null;
  readonly expiresAt: string | null;
  readonly chatId: string | null;
  readonly dedupeKey: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type FeedPanelDto = {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly specJson: Record<string, unknown>;
  readonly dataSource: string | null;
  readonly stateJson: Record<string, unknown>;
  readonly position: number;
  readonly chatId: string | null;
  readonly pinned: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type FeedPayload = {
  readonly cards: readonly FeedCardDto[];
  readonly panels: readonly FeedPanelDto[];
};

export type FeedCardPatchAction =
  | "snooze"
  | "dismiss"
  | "done"
  | "mark_running"
  | "pending";

export async function fetchFeed(): Promise<FeedPayload> {
  const data = await authedJson<FeedPayload>("/api/feed");
  return {
    cards: data.cards ?? [],
    panels: data.panels ?? [],
  };
}

export async function patchFeedCard(
  id: string,
  input: {
    readonly action: FeedCardPatchAction;
    readonly snoozeUntil?: string;
    readonly chatId?: string | null;
  },
): Promise<void> {
  await authedJson(`/api/feed/cards/${encodeURIComponent(id)}`, {
    method: "PATCH",
    json: input,
  });
}

export async function patchFeedPanel(
  id: string,
  input: {
    readonly title?: string;
    readonly subtitle?: string | null;
    readonly specJson?: Record<string, unknown>;
    readonly stateJson?: Record<string, unknown>;
    readonly position?: number;
    readonly pinned?: boolean;
    readonly archive?: boolean;
    readonly chatId?: string | null;
  },
): Promise<void> {
  await authedJson(`/api/feed/panels/${encodeURIComponent(id)}`, {
    method: "PATCH",
    json: input,
  });
}

/** Chat seed when the user taps Reply on a Feed panel. */
export function feedPanelReplySeed(panel: FeedPanelDto): string {
  return [
    `Reply about Feed panel "${panel.title}" (id: ${panel.id}).`,
    panel.subtitle ? `Subtitle: ${panel.subtitle}` : null,
    "Iterate with update_feed_panel. Current state:",
    "```json",
    JSON.stringify(
      { stateJson: panel.stateJson, specJson: panel.specJson },
      null,
      2,
    ),
    "```",
  ]
    .filter(Boolean)
    .join("\n");
}