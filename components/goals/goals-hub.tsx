"use client";

import { useEffect, useState, useTransition } from "react";

import { createGoalAction } from "@/app/actions/goals";
import { GoalRow, type GoalRowData } from "@/components/goals/goal-row";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function GoalsHub({
  goals: initialGoals,
  projects,
}: {
  readonly goals: readonly GoalRowData[];
  readonly projects: readonly { readonly id: string; readonly label: string }[];
}) {
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [goals, setGoals] = useState(initialGoals);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setGoals(initialGoals);
  }, [initialGoals]);

  const active = goals.filter((row) => row.status === "active");
  const done = goals.filter((row) => row.status === "done");

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-lg font-semibold">Goals</h1>
        <p className="text-sm text-muted-foreground">
          Outcomes you are steering toward — active first, done tucked away.
        </p>
      </header>

      <form
        className="flex flex-col gap-2 rounded-lg border bg-card p-3"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = title.trim();
          if (!trimmed) return;
          setError(null);
          startTransition(async () => {
            try {
              const goal = await createGoalAction({
                title: trimmed,
                projectId: projectId || null,
                targetDate: targetDate || null,
              });
              setGoals((current) => [
                {
                  id: goal.id,
                  title: goal.title,
                  status: goal.status,
                  targetDate: goal.targetDate,
                  projectId: goal.projectId,
                  projectName: goal.projectName,
                },
                ...current,
              ]);
              setTitle("");
              setTargetDate("");
            } catch (cause) {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not create goal.",
              );
            }
          });
        }}
      >
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New goal…"
          maxLength={200}
          aria-label="Goal title"
        />
        <div className="flex flex-wrap gap-2">
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-md border bg-background px-2 py-1.5 text-sm"
            aria-label="Project"
          >
            <option value="">No project</option>
            {projects.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="rounded-md border bg-background px-2 py-1.5 text-sm"
            aria-label="Target date"
          />
          <Button
            disabled={pending || !title.trim()}
            size="sm"
            type="submit"
          >
            Add goal
          </Button>
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </form>

      {active.length === 0 && done.length === 0 ? (
        <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
          No goals yet. Add one to track an outcome.
        </p>
      ) : null}

      {active.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Active
          </h2>
          <ul className="rounded-lg border bg-card">
            {active.map((goal) => (
              <GoalRow key={goal.id} goal={goal} />
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No active goals.</p>
      )}

      {done.length > 0 ? (
        <details className="rounded-lg border bg-card">
          <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted-foreground">
            Done ({done.length})
          </summary>
          <ul>
            {done.map((goal) => (
              <GoalRow key={goal.id} goal={goal} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
