"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckIcon } from "@/components/ui/icons";

import { updateGoalAction } from "@/app/actions/goals";
import { cn } from "@/lib/utils";

export type GoalRowData = {
  readonly id: string;
  readonly title: string;
  readonly status: "active" | "done";
  readonly targetDate: string | null;
  readonly projectName?: string | null;
  readonly projectId?: string | null;
};

/** Compact goal row with done toggle — shared by hubs and project tabs. */
export function GoalRow({
  goal,
  href,
}: {
  readonly goal: GoalRowData;
  readonly href?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const done = goal.status === "done";
  const link = href ?? `/goals/${goal.id}`;
  const meta = [
    goal.projectName,
    goal.targetDate
      ? new Date(`${goal.targetDate}T12:00:00`).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li className="flex items-center gap-2.5 border-b border-border/60 px-3 py-2 last:border-b-0">
      <button
        type="button"
        disabled={pending}
        aria-label={done ? "Mark active" : "Mark done"}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            try {
              await updateGoalAction(goal.id, {
                status: done ? "active" : "done",
              });
            } catch (cause) {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not update goal.",
              );
            }
          });
        }}
        className={cn(
          "flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors",
          done
            ? "border-violet-500/70 bg-violet-500/15 text-violet-600"
            : "border-border hover:border-foreground/40",
          pending && "opacity-50",
        )}
      >
        {done ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
      </button>
      <div className="min-w-0 flex-1">
        <Link
          href={link}
          className={cn(
            "truncate text-sm",
            done
              ? "text-muted-foreground line-through"
              : "font-medium text-foreground",
          )}
        >
          {goal.title}
        </Link>
        {meta ? (
          <p className="truncate text-xs text-muted-foreground">{meta}</p>
        ) : null}
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    </li>
  );
}
