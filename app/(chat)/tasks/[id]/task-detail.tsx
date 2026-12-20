"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import {
  deleteIssueAction,
  reopenIssueAction,
  resolveIssueAction,
  updateIssueAction,
} from "@/app/actions/issues";
import { TaskChecklist } from "@/components/tasks/task-checklist";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Option = { readonly id: string; readonly label: string };

export function TaskDetail({
  issue,
  areas,
  projects,
  goals,
}: {
  readonly issue: {
    readonly id: string;
    readonly title: string;
    readonly description: string | null;
    readonly status: "open" | "resolved";
    readonly dueDate: string | null;
    readonly reviewDate: string | null;
    readonly areaId: string;
    readonly areaName: string;
    readonly projectId: string | null;
    readonly goalId: string | null;
    readonly completionNote: string | null;
  };
  readonly areas: readonly Option[];
  readonly projects: readonly Option[];
  readonly goals: readonly Option[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState(issue.title);
  const [description, setDescription] = useState(issue.description ?? "");
  const [areaId, setAreaId] = useState(issue.areaId);
  const [projectId, setProjectId] = useState(issue.projectId ?? "");
  const [goalId, setGoalId] = useState(issue.goalId ?? "");
  const [dueDate, setDueDate] = useState(issue.dueDate ?? "");
  const [reviewDate, setReviewDate] = useState(issue.reviewDate ?? "");
  const [completionNote, setCompletionNote] = useState(issue.completionNote ?? "");
  const [status, setStatus] = useState(issue.status);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const resolved = status === "resolved";

  const save = () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setError("A title is required.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        await updateIssueAction(issue.id, {
          title: trimmed,
          description,
          areaId,
          projectId: projectId || null,
          goalId: goalId || null,
          dueDate: dueDate || null,
          reviewDate: reviewDate || null,
        });
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not save task.",
        );
      }
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="text-sm text-muted-foreground">
        <Link className="hover:text-foreground" href="/tasks">
          Tasks
        </Link>
        <span className="mx-1.5">/</span>
        <span className="text-foreground">{issue.title}</span>
      </div>

      {error ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="text-base font-semibold"
          aria-label="Title"
        />
        <Textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Notes — what you're waiting on, what done looks like…"
          className="min-h-28"
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Area
            <select
              value={areaId}
              onChange={(e) => setAreaId(e.target.value)}
              className="rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
            >
              {areas.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Project
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
            >
              <option value="">None</option>
              {projects.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Goal
            <select
              value={goalId}
              onChange={(e) => setGoalId(e.target.value)}
              className="rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
            >
              <option value="">None</option>
              {goals.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Due date
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Review date
            <input
              type="date"
              value={reviewDate}
              onChange={(e) => setReviewDate(e.target.value)}
              className="rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Note when you finish
          <Input
            placeholder="Picked up, 30 days"
            value={completionNote}
            onChange={(event) => setCompletionNote(event.target.value)}
          />
        </label>

        <div className="flex flex-wrap gap-2 pt-1">
          <Button disabled={pending} onClick={save} size="sm" type="button">
            {pending ? <Loader2Icon className="size-3.5 animate-spin" /> : null}
            Save
          </Button>
          <Button
            disabled={pending}
            size="sm"
            type="button"
            variant="outline"
            onClick={() => {
              setError(null);
              startTransition(async () => {
                const previousStatus = status;
                try {
                  const nextStatus = resolved ? "open" : "resolved";
                  setStatus(nextStatus);
                  if (resolved) await reopenIssueAction(issue.id);
                  else await resolveIssueAction(issue.id, completionNote);
                } catch (cause) {
                  setStatus(previousStatus);
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not update status.",
                  );
                }
              });
            }}
          >
            {resolved ? "Reopen" : "Resolve"}
          </Button>
          <Button
            disabled={pending}
            size="sm"
            type="button"
            variant="ghost"
            onClick={() => {
              if (!window.confirm("Delete this task?")) return;
              setError(null);
              startTransition(async () => {
                try {
                  await deleteIssueAction(issue.id);
                  router.push("/tasks");
                } catch (cause) {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not delete task.",
                  );
                }
              });
            }}
          >
            Delete
          </Button>
        </div>
      </div>
      <TaskChecklist issueId={issue.id} />
    </div>
  );
}
