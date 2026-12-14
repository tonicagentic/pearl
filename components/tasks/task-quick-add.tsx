"use client";

import { useState, useTransition } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import { createIssueAction } from "@/app/actions/issues";
import {
  createDefaultsForBucket,
  type TaskSmartBucket,
} from "@/lib/tasks/smart-lists";

/** Frictionless capture at the top of a smart list / project tasks tab. */
export function TaskQuickAdd({
  bucket = "inbox",
  projectId,
  goalId,
  placeholder = "Add a task…",
}: {
  readonly bucket?: TaskSmartBucket;
  readonly projectId?: string | null;
  readonly goalId?: string | null;
  readonly placeholder?: string;
}) {
  const [title, setTitle] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = title.trim();
        if (!trimmed) return;
        const defaults = createDefaultsForBucket(bucket);
        setError(null);
        startTransition(async () => {
          try {
            await createIssueAction({
              title: trimmed,
              areaName: defaults.areaName,
              dueDate: defaults.dueDate,
              reviewDate: defaults.reviewDate,
              projectId: projectId ?? null,
              goalId: goalId ?? null,
            });
            setTitle("");
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not create the task.",
            );
          }
        });
      }}
    >
      <div className="flex items-center gap-2 rounded-lg border border-border/80 bg-card px-3 py-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={placeholder}
          aria-label="New task"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        <button
          type="submit"
          disabled={pending || !title.trim()}
          className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50"
        >
          {pending ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            "Add"
          )}
        </button>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </form>
  );
}
