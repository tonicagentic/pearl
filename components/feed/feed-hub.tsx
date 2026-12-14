"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArchiveIcon,
  MoreHorizontalIcon,
  NewspaperIcon,
  ReplyIcon,
} from "@/components/ui/icons";

import { FeedPanelCard } from "@/components/feed/feed-panel-card";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type FeedCardDto = {
  readonly id: string;
  readonly source: string;
  readonly title: string;
  readonly summary: string | null;
  readonly ctaLabel: string;
  readonly prompt: string;
  readonly status: string;
  readonly scheduledFor: string | null;
};

export type FeedPanelDto = {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly specJson: Record<string, unknown>;
  readonly stateJson: Record<string, unknown>;
  readonly chatId: string | null;
  readonly pinned: boolean;
};

type FeedPayload = {
  readonly cards: readonly FeedCardDto[];
  readonly panels: readonly FeedPanelDto[];
};

export function FeedHub({
  initial,
}: {
  readonly initial?: FeedPayload | null;
}) {
  const router = useRouter();
  const [cards, setCards] = useState<readonly FeedCardDto[]>(
    initial?.cards ?? [],
  );
  const [panels, setPanels] = useState<readonly FeedPanelDto[]>(
    initial?.panels ?? [],
  );
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/feed", { credentials: "include" });
      if (!res.ok) {
        throw new Error("Could not load Feed.");
      }
      const data = (await res.json()) as FeedPayload;
      setCards(data.cards ?? []);
      setPanels(data.panels ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load Feed.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initial) {
      void refresh();
    }
  }, [initial, refresh]);

  const runCard = useCallback(
    async (card: FeedCardDto) => {
      await fetch(`/api/feed/cards/${card.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "mark_running" }),
      }).catch(() => {});
      const q = encodeURIComponent(card.prompt);
      router.push(`/?q=${q}`);
    },
    [router],
  );

  const patchCard = useCallback(
    async (id: string, action: "snooze" | "dismiss" | "done") => {
      await fetch(`/api/feed/cards/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      setCards((prev) => prev.filter((c) => c.id !== id));
    },
    [],
  );

  const archivePanel = useCallback(async (id: string) => {
    await fetch(`/api/feed/panels/${id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ archive: true }),
    });
    setPanels((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const updatePanelState = useCallback(
    async (id: string, stateJson: Record<string, unknown>) => {
      setPanels((prev) =>
        prev.map((panel) =>
          panel.id === id ? { ...panel, stateJson } : panel,
        ),
      );
      await fetch(`/api/feed/panels/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stateJson }),
      }).catch(() => {});
    },
    [],
  );

  const replyPanel = useCallback(
    (panel: FeedPanelDto, seedMessage?: string) => {
      const seed =
        seedMessage?.trim() ||
        [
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
      router.push(`/?q=${encodeURIComponent(seed)}`);
    },
    [router],
  );

  const startPrompt = useCallback(
    (prompt: string) => {
      router.push(`/?q=${encodeURIComponent(prompt)}`);
    },
    [router],
  );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <header className="flex items-start gap-3">
        <div className="mt-0.5 flex size-9 items-center justify-center rounded-md bg-muted text-foreground">
          <NewspaperIcon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-medium tracking-tight">Feed</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            One-tap Action Cards and live panels Pearl builds for you.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void refresh()}
        >
          Refresh
        </Button>
      </header>

      {error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {loading && cards.length === 0 && panels.length === 0 ? (
        <p className="text-sm text-muted-foreground">Loading Feed…</p>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">
          Action Cards
        </h2>
        {cards.length === 0 ? (
          <div className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-6">
            <p className="text-sm text-muted-foreground">
              Nothing urgent right now. Pearl will drop cards here for bills,
              reminders, and paced follow-ups.
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="self-start"
              onClick={() =>
                startPrompt(
                  "Scan my reminders and inbox for anything that should become a Feed Action Card today.",
                )
              }
            >
              Ask Pearl to scan for follow-ups
            </Button>
          </div>
        ) : (
          cards.map((card) => (
            <article
              key={card.id}
              className={cn(
                "flex flex-col gap-3 rounded-lg border bg-card px-4 py-3",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">
                    {card.source}
                  </p>
                  <h3 className="mt-0.5 text-base font-medium">{card.title}</h3>
                  {card.summary ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {card.summary}
                    </p>
                  ) : null}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Card actions"
                    >
                      <MoreHorizontalIcon className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() => void patchCard(card.id, "snooze")}
                    >
                      Snooze 4h
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => void patchCard(card.id, "done")}
                    >
                      Mark done
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => void patchCard(card.id, "dismiss")}
                    >
                      Dismiss
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div>
                <Button type="button" size="sm" onClick={() => void runCard(card)}>
                  {card.ctaLabel}
                </Button>
              </div>
            </article>
          ))
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">Panels</h2>
        {panels.length === 0 ? (
          <div className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-6">
            <p className="text-sm text-muted-foreground">
              Ask Pearl to put a tracker or dashboard on your Feed — then Reply
              to iterate it.
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="self-start"
              onClick={() =>
                startPrompt(
                  "Build a daily habit tracker panel on my Feed using create_feed_panel.",
                )
              }
            >
              Build a daily habit tracker panel
            </Button>
          </div>
        ) : (
          panels.map((panel) => (
            <FeedPanelCard
              key={panel.id}
              panel={panel}
              onReply={(seed) => replyPanel(panel, seed)}
              onArchive={() => void archivePanel(panel.id)}
              onStateChange={(state) => void updatePanelState(panel.id, state)}
            />
          ))
        )}
      </section>

      <p className="text-xs text-muted-foreground">
        Prefer Agents? They still live under{" "}
        <Link href="/agents" className="underline underline-offset-2">
          Agents
        </Link>
        .
      </p>
    </div>
  );
}
