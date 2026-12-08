import type { Metadata } from "next";
import { Suspense } from "react";

import { TasksHub } from "@/components/tasks/tasks-hub";
import {
  ensureDefaultAreas,
  ensureUserForPrincipal,
  listOpenIssues,
  listRecentlyResolvedIssues,
} from "@/lib/db/issues";
import {
  isTaskSmartBucket,
  type TaskSmartBucket,
} from "@/lib/tasks/smart-lists";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Tasks",
};

export default function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ list?: string }>;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
          <Suspense fallback={<TasksFallback />}>
            <ResolvedTasks searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

function TasksFallback() {
  return (
    <div className="rounded-lg border bg-card px-4 py-4 text-sm text-muted-foreground">
      Loading tasks…
    </div>
  );
}

async function ResolvedTasks({
  searchParams,
}: {
  readonly searchParams: Promise<{ list?: string }>;
}) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus);
  const params = await searchParams;
  const activeList: TaskSmartBucket | null =
    typeof params.list === "string" && isTaskSmartBucket(params.list)
      ? params.list
      : null;

  if (!viewer || setupStatus.storageMode !== "database") {
    return (
      <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Sign in with durable storage configured to track tasks.
      </p>
    );
  }

  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });
  await ensureDefaultAreas(viewer.id);

  const [openIssues, resolvedIssues] = await Promise.all([
    listOpenIssues(viewer.id),
    listRecentlyResolvedIssues(
      viewer.id,
      new Date(Date.now() - 30 * 86_400_000).toISOString(),
    ),
  ]);

  const issues = [...openIssues, ...resolvedIssues].map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    dueDate: row.dueDate,
    reviewDate: row.reviewDate,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    areaName: row.areaName,
    projectId: row.projectId,
    goalId: row.goalId,
  }));

  return <TasksHub issues={issues} activeList={activeList} />;
}
