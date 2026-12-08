import type { Metadata } from "next";
import { Suspense } from "react";

import { GoalsHub } from "@/components/goals/goals-hub";
import { ensureUserForPrincipal } from "@/lib/db/issues";
import { listAllGoals } from "@/lib/db/project-goals";
import { listProjects } from "@/lib/db/projects";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Goals",
};

export default function GoalsPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
          <Suspense
            fallback={
              <p className="text-sm text-muted-foreground">Loading goals…</p>
            }
          >
            <ResolvedGoals />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function ResolvedGoals() {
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

  const [goals, projects] = await Promise.all([
    listAllGoals(viewer.id),
    listProjects(viewer.id),
  ]);

  return (
    <GoalsHub
      goals={goals.map((goal) => ({
        id: goal.id,
        title: goal.title,
        status: goal.status,
        targetDate: goal.targetDate,
        projectId: goal.projectId,
        projectName: goal.projectName,
      }))}
      projects={projects.map((row) => ({ id: row.id, label: row.name }))}
    />
  );
}
