import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import {
  ensureDefaultAreas,
  ensureUserForPrincipal,
  flattenAreaOptions,
  getIssue,
  listAreas,
} from "@/lib/db/issues";
import { listAllGoals } from "@/lib/db/project-goals";
import { listProjects } from "@/lib/db/projects";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

import { TaskDetail } from "./task-detail";

export const metadata: Metadata = {
  title: "Task",
};

export default function TaskPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
          <Suspense
            fallback={
              <p className="text-sm text-muted-foreground">Loading task…</p>
            }
          >
            <ResolvedTask params={params} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function ResolvedTask({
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
        Sign in with durable storage configured to manage tasks.
      </p>
    );
  }

  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });
  await ensureDefaultAreas(viewer.id);

  const issue = await getIssue(viewer.id, id);
  if (!issue) notFound();

  const [tree, projects, goals] = await Promise.all([
    listAreas(viewer.id),
    listProjects(viewer.id),
    listAllGoals(viewer.id),
  ]);

  return (
    <TaskDetail
      issue={{
        id: issue.id,
        title: issue.title,
        description: issue.description,
        status: issue.status,
        dueDate: issue.dueDate,
        reviewDate: issue.reviewDate,
        areaId: issue.areaId,
        areaName: issue.areaName,
        projectId: issue.projectId,
        goalId: issue.goalId,
        completionNote: issue.completionNote,
      }}
      areas={flattenAreaOptions(tree)}
      projects={projects.map((row) => ({ id: row.id, label: row.name }))}
      goals={goals.map((row) => ({ id: row.id, label: row.title }))}
    />
  );
}
