import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { listCustomAgents } from "@/lib/custom-agents/store";
import { listAgentTemplates } from "@/lib/custom-agents/templates";
import {
  ensureUserForPrincipal,
  listProjectIssues,
} from "@/lib/db/issues";
import {
  listLabelsForProject,
  listProjectLabels,
} from "@/lib/db/project-labels";
import { listProjectGoals } from "@/lib/db/project-goals";
import { listProjectNotes } from "@/lib/db/project-notes";
import { getProject, listProjectChats } from "@/lib/db/projects";
import { listProjectArtifacts } from "@/lib/db/project-artifacts";
import { listProjectUpdates } from "@/lib/db/project-updates";
import { listProjectPins } from "@/lib/db/workbench-pins";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

import { ProjectWorkspace } from "./project-workspace";

export const metadata: Metadata = {
  title: "Project",
};

export default function ProjectPage({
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
              <p className="text-sm text-muted-foreground">Loading project…</p>
            }
          >
            <ResolvedProject params={params} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function ResolvedProject({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id: projectId } = await params;
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);

  if (!viewer || setup.storageMode !== "database") {
    return (
      <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Sign in with durable storage configured to manage projects.
      </p>
    );
  }

  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });

  const owned = await getProject(viewer.id, projectId);
  if (!owned) notFound();

  const [
    artifacts,
    chats,
    pins,
    agents,
    templates,
    labels,
    catalog,
    updates,
    issues,
    goals,
    notes,
  ] = await Promise.all([
    listProjectArtifacts(viewer.id, owned.id),
    listProjectChats(viewer.id, owned.id),
    listProjectPins(viewer.id, owned.id),
    listCustomAgents(viewer.id, { projectId: owned.id }),
    listAgentTemplates(viewer.id, { projectId: owned.id }),
    listLabelsForProject(viewer.id, owned.id),
    listProjectLabels(viewer.id),
    listProjectUpdates(viewer.id, owned.id),
    listProjectIssues(viewer.id, owned.id),
    listProjectGoals(viewer.id, owned.id),
    listProjectNotes(viewer.id, owned.id),
  ]);

  return (
    <>
      <div className="text-sm text-muted-foreground">
        <Link className="hover:text-foreground" href="/projects">
          Projects
        </Link>
        <span className="mx-1.5">/</span>
        <span className="text-foreground">{owned.name}</span>
      </div>
      <ProjectWorkspace
        agents={agents.map((row) => ({
          id: row.id,
          name: row.name,
          role: row.role,
          instructions: row.instructions,
          accent: row.accent,
          markShape: row.markShape,
          markTalk: row.markTalk,
          markBrows: row.markBrows,
          markGaze: row.markGaze,
          chatId: row.chatId,
        }))}
        catalog={catalog}
        chats={chats.map((row) => ({
          id: row.id,
          title: row.title,
          updatedAt: row.updatedAt.toISOString(),
        }))}
        files={artifacts.map((row) => ({
          id: row.id,
          title: row.title,
          pathname: row.pathname,
          updatedAt: row.createdAt,
        }))}
        goals={goals.map((goal) => ({
          id: goal.id,
          title: goal.title,
          status: goal.status,
          targetDate: goal.targetDate,
          projectId: goal.projectId,
          projectName: goal.projectName,
        }))}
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
        labels={labels}
        notes={notes}
        pins={pins.map((pin) => ({
          id: pin.id,
          fullName: pin.fullName,
          vercelProjectId: pin.vercelProjectId ?? null,
        }))}
        project={{
          id: owned.id,
          name: owned.name,
          instructions: owned.instructions,
          status: owned.status,
          priority: owned.priority,
          startDate: owned.startDate,
          targetDate: owned.targetDate,
          iconKey: owned.iconKey ?? null,
          color: owned.color ?? null,
        }}
        templates={templates}
        updates={updates}
      />
    </>
  );
}
