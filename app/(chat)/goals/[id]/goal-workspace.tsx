"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import {
  deleteGoalAction,
  updateGoalAction,
} from "@/app/actions/goals";
import { createNoteAction } from "@/app/actions/notes";
import type { GoalRowData } from "@/components/goals/goal-row";
import { WorkspaceTabs } from "@/components/projects/workspace-tabs";
import { TaskQuickAdd } from "@/components/tasks/task-quick-add";
import { TaskRow, type TaskRowIssue } from "@/components/tasks/task-row";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ProjectNoteSummaryDto } from "@/lib/db/project-notes";
import type { ProjectUpdateDto } from "@/lib/db/project-updates";

const TABS = [
  { id: "details", label: "Details" },
  { id: "updates", label: "Updates" },
  { id: "tasks", label: "Tasks" },
  { id: "notes", label: "Notes" },
  { id: "chats", label: "Chats" },
] as const;

type GoalTab = (typeof TABS)[number]["id"];

function isGoalTab(value: string | null): value is GoalTab {
  return TABS.some((tab) => tab.id === value);
}

type GoalProps = GoalRowData & {
  readonly notes: string | null;
  readonly progressStatus: string | null;
};

type ChatProps = {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
};

type ProjectOption = { readonly id: string; readonly label: string };

export function GoalWorkspace({
  goal: initialGoal,
  issues,
  notes: initialNotes,
  updates,
  chats,
  projects,
  statusOverview,
}: {
  readonly goal: GoalProps;
  readonly issues: readonly TaskRowIssue[];
  readonly notes: readonly ProjectNoteSummaryDto[];
  readonly updates: readonly ProjectUpdateDto[];
  readonly chats: readonly ChatProps[];
  readonly projects: readonly ProjectOption[];
  readonly statusOverview: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: GoalTab = isGoalTab(tabParam) ? tabParam : "details";

  const [goal, setGoal] = useState(initialGoal);
  const [title, setTitle] = useState(initialGoal.title);
  const [notesBody, setNotesBody] = useState(initialGoal.notes ?? "");
  const [targetDate, setTargetDate] = useState(initialGoal.targetDate ?? "");
  const [projectId, setProjectId] = useState(initialGoal.projectId ?? "");
  const [noteTitle, setNoteTitle] = useState("");
  const [notes, setNotes] = useState(initialNotes);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setGoal(initialGoal);
    setTitle(initialGoal.title);
    setNotesBody(initialGoal.notes ?? "");
    setTargetDate(initialGoal.targetDate ?? "");
    setProjectId(initialGoal.projectId ?? "");
  }, [initialGoal]);
  useEffect(() => {
    setNotes(initialNotes);
  }, [initialNotes]);

  const openIssues = issues.filter((row) => row.status === "open");

  const setTab = (next: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "details") params.delete("tab");
    else params.set("tab", next);
    const qs = params.toString();
    router.replace(
      qs ? `/goals/${goal.id}?${qs}` : `/goals/${goal.id}`,
      { scroll: false },
    );
  };

  const saveDetails = () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setError("A title is required.");
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const updated = await updateGoalAction(goal.id, {
          title: trimmed,
          notes: notesBody || null,
          targetDate: targetDate || null,
          projectId: projectId || null,
        });
        setGoal((current) => ({
          ...current,
          title: updated.title,
          notes: updated.notes,
          targetDate: updated.targetDate,
          projectId: updated.projectId,
          projectName: updated.projectName,
          status: updated.status,
        }));
        router.refresh();
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not save goal.",
        );
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="text-sm text-muted-foreground">
        <Link className="hover:text-foreground" href="/goals">
          Goals
        </Link>
        <span className="mx-1.5">/</span>
        <span className="text-foreground">{goal.title}</span>
      </div>

      {error ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <header className="sticky top-0 z-10 -mx-1 space-y-3 border-b border-border/70 bg-background/95 px-1 pb-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <Input
              className="h-9 border-transparent bg-transparent px-0 text-lg font-semibold shadow-none focus-visible:border-border focus-visible:bg-background focus-visible:px-2"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => {
                if (title.trim() && title.trim() !== goal.title) saveDetails();
              }}
            />
            <p className="text-xs text-muted-foreground">
              {goal.projectName ? `${goal.projectName} · ` : null}
              {goal.status === "done" ? "Done" : "Active"}
              {goal.targetDate ? ` · target ${goal.targetDate}` : null}
            </p>
          </div>
          <div className="flex gap-1.5">
            <Button
              disabled={pending}
              size="sm"
              type="button"
              variant="outline"
              onClick={() => {
                setError(null);
                startTransition(async () => {
                  try {
                    const updated = await updateGoalAction(goal.id, {
                      status: goal.status === "done" ? "active" : "done",
                    });
                    setGoal((current) => ({
                      ...current,
                      status: updated.status,
                    }));
                    router.refresh();
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not update status.",
                    );
                  }
                });
              }}
            >
              {goal.status === "done" ? "Reopen" : "Mark done"}
            </Button>
            <Button
              disabled={pending}
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => {
                if (!window.confirm(`Delete goal “${goal.title}”?`)) return;
                setError(null);
                startTransition(async () => {
                  try {
                    await deleteGoalAction(goal.id);
                    router.push("/goals");
                    router.refresh();
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not delete goal.",
                    );
                  }
                });
              }}
            >
              Delete
            </Button>
          </div>
        </div>
        <WorkspaceTabs tabs={TABS} value={tab} onChange={setTab} />
      </header>

      {tab === "details" ? (
        <section className="flex flex-col gap-4">
          <div className="rounded-lg border bg-muted/30 px-3.5 py-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Status
            </p>
            <p className="mt-0.5 text-sm font-semibold">
              {goal.progressStatus
                ? goal.progressStatus.replaceAll("_", " ")
                : "No status yet"}
            </p>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {statusOverview.trim() || "No overview yet."}
            </p>
          </div>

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
            Target date
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Notes
            <Textarea
              value={notesBody}
              onChange={(e) => setNotesBody(e.target.value)}
              className="min-h-28 text-sm text-foreground"
              placeholder="Context for this goal…"
            />
          </label>

          <Button
            disabled={pending}
            onClick={saveDetails}
            size="sm"
            type="button"
            className="self-start"
          >
            Save
          </Button>
        </section>
      ) : null}

      {tab === "updates" ? (
        <section className="flex flex-col gap-3">
          {updates.length === 0 ? (
            <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
              No updates yet.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border bg-card">
              {updates.map((row) => (
                <li key={row.id} className="px-3 py-3">
                  <p className="whitespace-pre-wrap text-sm">{row.body}</p>
                  <p
                    className="mt-1 text-xs text-muted-foreground"
                    suppressHydrationWarning
                  >
                    {new Date(row.createdAt).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      timeZone: "UTC",
                    })}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {tab === "tasks" ? (
        <section className="flex flex-col gap-3">
          <TaskQuickAdd
            goalId={goal.id}
            projectId={goal.projectId}
            placeholder="Add a goal task…"
          />
          {openIssues.length === 0 ? (
            <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
              No open tasks on this goal.
            </p>
          ) : (
            <ul className="rounded-lg border bg-card">
              {openIssues.map((issue) => (
                <TaskRow
                  key={issue.id}
                  issue={issue}
                  href={`/tasks/${issue.id}`}
                />
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {tab === "notes" ? (
        <section className="flex flex-col gap-3">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const trimmed = noteTitle.trim();
              if (!trimmed) return;
              setError(null);
              startTransition(async () => {
                try {
                  const note = await createNoteAction({
                    title: trimmed,
                    goalId: goal.id,
                    projectId: goal.projectId,
                    markdown: `# ${trimmed}\n\n`,
                  });
                  setNotes((current) => [
                    {
                      id: note.id,
                      projectId: note.projectId,
                      projectName: note.projectName,
                      goalId: note.goalId,
                      title: note.title,
                      preview: null,
                      updatedAt: note.updatedAt,
                    },
                    ...current,
                  ]);
                  setNoteTitle("");
                  router.refresh();
                } catch (cause) {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not create note.",
                  );
                }
              });
            }}
          >
            <Input
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="New note title…"
              maxLength={200}
            />
            <Button
              disabled={pending || !noteTitle.trim()}
              size="sm"
              type="submit"
            >
              Add
            </Button>
          </form>
          {notes.length === 0 ? (
            <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
              No notes yet.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border bg-card">
              {notes.map((note) => (
                <li key={note.id} className="px-3 py-3">
                  <div className="truncate text-sm font-medium">{note.title}</div>
                  {note.preview ? (
                    <p className="truncate text-xs text-muted-foreground">
                      {note.preview}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {tab === "chats" ? (
        <section className="flex flex-col gap-3">
          {chats.length === 0 ? (
            <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
              No chats linked to this goal yet.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border bg-card">
              {chats.map((row) => (
                <li key={row.id}>
                  <Link
                    className="flex items-center justify-between gap-3 px-3 py-3 hover:bg-muted/40"
                    href={`/chat/${row.id}`}
                  >
                    <div className="truncate text-sm font-medium">
                      {row.title}
                    </div>
                    <span className="text-xs text-muted-foreground">Open</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
