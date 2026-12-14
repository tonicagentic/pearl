"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckIcon } from "@/components/ui/icons";

import {
  reopenIssueAction,
  resolveIssueAction,
} from "@/app/actions/issues";
import { cn } from "@/lib/utils";

export type TaskRowIssue = {
  readonly id: string;
  readonly title: string;
  readonly status: "open" | "resolved";
  readonly dueDate: string | null;
  readonly reviewDate: string | null;
  readonly areaName: string;
  readonly projectId?: string | null;
  readonly goalId?: string | null;
};

/** Compact task row with complete control — shared by hubs and project tabs. */
export function TaskRow({
  issue,
  href,
  subtitle,
}: {
  readonly issue: TaskRowIssue;
  readonly href?: string;
  readonly subtitle?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const resolved = issue.status === "resolved";
  const meta =
    subtitle ??
    [
      issue.areaName,
      issue.dueDate ? `due ${issue.dueDate}` : null,
      issue.reviewDate ? `review ${issue.reviewDate}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

  const toggle = () => {
    setError(null);
    startTransition(async () => {
      try {
        if (resolved) await reopenIssueAction(issue.id);
        else await resolveIssueAction(issue.id);
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not update task.",
        );
      }
    });
  };

  const titleClass = cn(
    "truncate text-sm",
    resolved ? "text-muted-foreground line-through" : "font-medium text-foreground",
  );

  return (
    <li className="flex items-center gap-2.5 border-b border-border/60 px-3 py-2 last:border-b-0">
      <button
        type="button"
        disabled={pending}
        onClick={toggle}
        aria-label={resolved ? "Reopen task" : "Complete task"}
        className={cn(
          "flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors",
          resolved
            ? "border-violet-500/70 bg-violet-500/15 text-violet-600"
            : "border-border hover:border-foreground/40",
          pending && "opacity-50",
        )}
      >
        {resolved ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
      </button>
      <div className="min-w-0 flex-1">
        {href ? (
          <Link className={titleClass} href={href}>
            {issue.title}
          </Link>
        ) : (
          <span className={titleClass}>{issue.title}</span>
        )}
        {meta ? (
          <p className="truncate text-xs text-muted-foreground">{meta}</p>
        ) : null}
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    </li>
  );
}
