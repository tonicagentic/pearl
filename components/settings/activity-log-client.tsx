"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircleIcon,
  BellIcon,
  BookOpenIcon,
  CheckCircle2Icon,
  ClockIcon,
  FileTextIcon,
  MessageSquareIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  XCircleIcon,
  ZapIcon,
} from "@/components/ui/icons";

import type { ActivityCategory, ActivityItem } from "@/lib/activity/log";

const FILTERS: ReadonlyArray<{
  readonly id: ActivityCategory | "all";
  readonly label: string;
}> = [
  { id: "all", label: "All" },
  { id: "action", label: "Actions & approvals" },
  { id: "automation", label: "Automations" },
  { id: "file", label: "Files" },
  { id: "wiki", label: "Wiki" },
  { id: "notification", label: "Notifications" },
  { id: "update", label: "Updates" },
];

export function ActivityLogClient({
  initialItems,
}: {
  readonly initialItems: readonly ActivityItem[];
}) {
  const [category, setCategory] = useState<ActivityCategory | "all">("all");
  const [items, setItems] = useState<readonly ActivityItem[]>(initialItems);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (nextCategory: ActivityCategory | "all") => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/activity?category=${encodeURIComponent(nextCategory)}&limit=80`,
        { cache: "no-store" },
      );
      if (!response.ok) {
        throw new Error("Could not load activity.");
      }
      const data = (await response.json()) as {
        readonly items?: readonly ActivityItem[];
      };
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load activity.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (category === "all") {
      setItems(initialItems);
      return;
    }
    void load(category);
  }, [category, initialItems, load]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((filter) => {
            const active = filter.id === category;
            return (
              <button
                key={filter.id}
                type="button"
                onClick={() => setCategory(filter.id)}
                className={
                  active
                    ? "rounded-full bg-foreground px-3 py-1 text-xs font-medium text-background transition-colors"
                    : "rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                }
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void load(category)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
        >
          <RefreshCwIcon
            className={`size-3.5 ${loading ? "animate-spin" : ""}`}
          />
          Refresh
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void load(category)}
            className="text-xs font-medium underline"
          >
            Try again
          </button>
        </div>
      ) : null}

      {items.length === 0 && !loading ? (
        <div className="rounded-lg border border-border bg-card px-6 py-10 text-center">
          <ShieldCheckIcon className="mx-auto mb-2 size-6 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">
            No activity recorded yet
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Approvals, outbound tool calls, file revisions, wiki edits, and
            automation runs will appear here.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          {items.map((item) => {
            const href = linkForItem(item);
            return (
              <li
                key={item.id}
                className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/30"
              >
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <CategoryIcon category={item.category} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-foreground">
                      {item.title}
                    </span>
                    <ActorPill actor={item.actor} />
                    <StatusPill status={item.status} />
                  </div>
                  {item.detail ? (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {item.detail}
                    </p>
                  ) : null}
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                    <time dateTime={item.createdAt}>
                      {formatTimestamp(item.createdAt)}
                    </time>
                    {href ? (
                      <Link
                        href={href.url}
                        className="font-medium text-foreground/80 underline-offset-2 hover:underline"
                      >
                        {href.label}
                      </Link>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function CategoryIcon({ category }: { readonly category: ActivityCategory }) {
  switch (category) {
    case "action":
      return <ShieldCheckIcon className="size-3.5" />;
    case "automation":
      return <ZapIcon className="size-3.5" />;
    case "file":
      return <FileTextIcon className="size-3.5" />;
    case "wiki":
      return <BookOpenIcon className="size-3.5" />;
    case "notification":
      return <BellIcon className="size-3.5" />;
    case "update":
      return <MessageSquareIcon className="size-3.5" />;
  }
}

function ActorPill({ actor }: { readonly actor: ActivityItem["actor"] }) {
  const label =
    actor === "agent" ? "Pearl" : actor === "user" ? "You" : "System";
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
      {label}
    </span>
  );
}

function StatusPill({ status }: { readonly status: ActivityItem["status"] }) {
  if (status === "ok") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
        <CheckCircle2Icon className="size-3 text-emerald-600 dark:text-emerald-400" />
      </span>
    );
  }
  if (status === "pending") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
        <ClockIcon className="size-3" />
        Pending
      </span>
    );
  }
  if (status === "denied") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
        <XCircleIcon className="size-3" />
        Declined
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive">
      <AlertCircleIcon className="size-3" />
      Failed
    </span>
  );
}

function linkForItem(
  item: ActivityItem,
): { readonly url: string; readonly label: string } | null {
  if (item.chatId) return { url: `/chat/${item.chatId}`, label: "Open chat" };
  if (item.wikiPageId) {
    return { url: `/wiki/${item.wikiPageId}`, label: "Open wiki page" };
  }
  if (item.projectId) {
    return { url: `/projects/${item.projectId}`, label: "Open project" };
  }
  if (item.goalId) return { url: `/goals/${item.goalId}`, label: "Open goal" };
  return null;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
