import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { ensureUserForPrincipal, listGoalIssues } from "@/lib/db/issues";
import { getGoal, type ProjectGoalDto } from "@/lib/db/project-goals";
import { listGoalNotes } from "@/lib/db/project-notes";
import {
  listGoalUpdates,
  type ProjectUpdateDto,
} from "@/lib/db/project-updates";
import { listGoalChats, listProjects } from "@/lib/db/projects";
import { getGoalStatusSummary } from "@/lib/goals/status-summary";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

import { GoalWorkspace } from "./goal-workspace";

export const metadata: Metadata = {
  title: "Goal",
};

export default function GoalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
          <Suspense
            fallback={
              <p className="text-sm text-muted-foreground">Loading goal…</p>
            }
          >
            <ResolvedGoal params={params} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function ResolvedGoal({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);

  if (!viewer || setup.storageMode !== "database") {
    return (
      <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Sign in with durable storage configured to manage goals.
      </p>
    );
  }

  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });

  const goal = await getGoal(viewer.id, id);
  if (!goal) notFound();

  const [issues, notes, updates, chats, projects] = await Promise.all([
    listGoalIssues(viewer.id, id),
    listGoalNotes(viewer.id, id),
    listGoalUpdates(viewer.id, id),
    listGoalChats(viewer.id, id),
    listProjects(viewer.id),
  ]);

  return (
    <GoalWorkspace
      goal={{
        id: goal.id,
        title: goal.title,
        status: goal.status,
        targetDate: goal.targetDate,
        projectId: goal.projectId,
        projectName: goal.projectName,
        notes: goal.notes,
        progressStatus: goal.progressStatus,
      }}
      issues={issues.map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        dueDate: row.dueDate,
        reviewDate: row.reviewDate,
        areaName: row.areaName,
        projectId: row.projectId,
        goalId: row.goalId,
      }))}
      notes={notes}
      updates={updates}
      chats={chats.map((row) => ({
        id: row.id,
        title: row.title,
        updatedAt: row.updatedAt.toISOString(),
      }))}
      projects={projects.map((row) => ({ id: row.id, label: row.name }))}
      statusOverview={
        <Suspense
          fallback={
            <span className="text-muted-foreground">Summarizing activity…</span>
          }
        >
          <GoalStatusOverview
            userId={viewer.id}
            goalId={id}
            goal={goal}
            updates={updates}
          />
        </Suspense>
      }
    />
  );
}

async function GoalStatusOverview({
  userId,
  goalId,
  goal,
  updates,
}: {
  readonly userId: string;
  readonly goalId: string;
  readonly goal: ProjectGoalDto;
  readonly updates: readonly ProjectUpdateDto[];
}): Promise<ReactNode> {
  const summary = await getGoalStatusSummary(userId, goalId, {
    goal,
    updates,
  }).catch(() => null);
  return summary?.overview?.trim() || "No overview yet.";
}
