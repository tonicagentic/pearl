"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArchiveIcon,
  BoxIcon,
  CalendarDaysIcon,
  InboxIcon,
  LayersIcon,
  StarIcon,
  type LucideIcon,
} from "lucide-react";

import { TaskQuickAdd } from "@/components/tasks/task-quick-add";
import { TaskRow } from "@/components/tasks/task-row";
import {
  issuesForSmartBucket,
  searchIssues,
  smartListCounts,
  TASK_SMART_LIST_META,
  type SmartListIssue,
  type TaskSmartBucket,
} from "@/lib/tasks/smart-lists";
import { cn } from "@/lib/utils";

const BUCKET_ICONS: Record<TaskSmartBucket, LucideIcon> = {
  inbox: InboxIcon,
  today: StarIcon,
  upcoming: CalendarDaysIcon,
  anytime: LayersIcon,
  someday: BoxIcon,
  logbook: ArchiveIcon,
};

const TODAY_PREVIEW = 5;

export type HubIssue = SmartListIssue & {
  readonly projectId: string | null;
  readonly goalId: string | null;
};

/** Smart-list hub for /tasks — list picker or focused bucket via ?list=. */
export function TasksHub({
  issues,
  activeList,
}: {
  readonly issues: readonly HubIssue[];
  readonly activeList: TaskSmartBucket | null;
}) {
  const [query, setQuery] = useState("");
  const counts = useMemo(() => smartListCounts(issues), [issues]);
  const todayPreview = useMemo(
    () => issuesForSmartBucket(issues, "today").slice(0, TODAY_PREVIEW),
    [issues],
  );
  const hits = useMemo(() => searchIssues(issues, query), [issues, query]);
  const searching = query.trim().length > 0;

  if (activeList) {
    const meta =
      TASK_SMART_LIST_META.find((row) => row.id === activeList) ??
      TASK_SMART_LIST_META[0]!;
    const rows = issuesForSmartBucket(issues, activeList);
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Link className="hover:text-foreground" href="/tasks">
            Tasks
          </Link>
          <span>/</span>
          <span className="text-foreground">{meta.label}</span>
        </div>
        {activeList !== "logbook" ? (
          <TaskQuickAdd bucket={activeList} />
        ) : null}
        {rows.length === 0 ? (
          <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
            Nothing in {meta.label.toLowerCase()}.
          </p>
        ) : (
          <ul className="rounded-lg border bg-card">
            {rows.map((issue) => (
              <TaskRow
                key={issue.id}
                issue={issue}
                href={`/tasks/${issue.id}`}
              />
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Tasks</h1>
          <p className="text-sm text-muted-foreground">
            Smart lists for open loops — capture, then work Today and Upcoming.
          </p>
        </div>
      </header>

      <TaskQuickAdd bucket="inbox" />

      <label className="block">
        <span className="sr-only">Search tasks</span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Quick find…"
          className="w-full rounded-lg border border-border/80 bg-card px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-foreground/30"
        />
      </label>

      {searching ? (
        hits.length === 0 ? (
          <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
            No matches.
          </p>
        ) : (
          <ul className="rounded-lg border bg-card">
            {hits.map((issue) => (
              <TaskRow
                key={issue.id}
                issue={issue}
                href={`/tasks/${issue.id}`}
              />
            ))}
          </ul>
        )
      ) : (
        <>
          <ul className="overflow-hidden rounded-lg border bg-card">
            {TASK_SMART_LIST_META.map((meta, index) => {
              const Icon = BUCKET_ICONS[meta.id];
              return (
                <li key={meta.id}>
                  <Link
                    href={`/tasks?list=${meta.id}`}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2.5 hover:bg-muted/40",
                      index > 0 && "border-t border-border/60",
                    )}
                  >
                    <Icon className="size-4 text-muted-foreground" />
                    <span className="flex-1 text-sm font-medium">
                      {meta.label}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {counts[meta.id]}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>

          {todayPreview.length > 0 ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Today
                </h2>
                <Link
                  href="/tasks?list=today"
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  See all
                </Link>
              </div>
              <ul className="rounded-lg border bg-card">
                {todayPreview.map((issue) => (
                  <TaskRow
                    key={issue.id}
                    issue={issue}
                    href={`/tasks/${issue.id}`}
                  />
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
