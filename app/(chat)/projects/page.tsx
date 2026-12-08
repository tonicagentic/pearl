import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CreateProjectForm } from "./create-project-form";
import { ProjectMark } from "@/components/projects/project-mark";
import {
  priorityLabel,
  statusDotClass,
  statusLabel,
} from "@/components/projects/project-property-meta";
import { ensureUserForPrincipal } from "@/lib/db/issues";
import { listLabelsForProjects } from "@/lib/db/project-labels";
import {
  listProjectIssueCounts,
  listProjects,
} from "@/lib/db/projects";
import { groupProjectsByStatus } from "@/lib/projects/list-sections";
import { serializeProject } from "@/lib/projects/serialize";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Projects",
};

export default function ProjectsPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold">Projects</h1>
              <p className="text-sm text-muted-foreground">
                Status-grouped workspaces with tasks, goals, and shared context.
              </p>
            </div>
          </header>
          <Suspense
            fallback={
              <p className="text-sm text-muted-foreground">Loading projects…</p>
            }
          >
            <ResolvedProjects />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function ResolvedProjects() {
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

  const projects = await listProjects(viewer.id);
  const [labelsByProject, issueCounts] = await Promise.all([
    listLabelsForProjects(
      viewer.id,
      projects.map((row) => row.id),
    ),
    listProjectIssueCounts(
      viewer.id,
      projects.map((row) => row.id),
    ),
  ]);

  const serialized = projects.map((row) =>
    serializeProject(
      row,
      labelsByProject.get(row.id) ?? [],
      issueCounts.get(row.id),
    ),
  );
  const sections = groupProjectsByStatus(serialized);

  return (
    <>
      <CreateProjectForm />
      {serialized.length === 0 ? (
        <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
          No projects yet. Create one to keep plans and related chats together.
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          {sections.map((section) => (
            <section key={section.id} className="flex flex-col gap-2">
              <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {section.label}
                <span className="ml-2 tabular-nums text-muted-foreground/70">
                  {section.projects.length}
                </span>
              </h2>
              {section.projects.length === 0 ? (
                <p className="text-sm text-muted-foreground">None</p>
              ) : (
                <ul className="divide-y rounded-lg border bg-card">
                  {section.projects.map((row) => (
                    <li key={row.id}>
                      <Link
                        className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/40"
                        href={`/projects/${row.id}`}
                      >
                        <ProjectMark
                          name={row.name}
                          iconKey={row.iconKey}
                          color={row.color}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">
                            {row.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <span
                                className={`size-1.5 rounded-full ${statusDotClass(row.status)}`}
                              />
                              {statusLabel(row.status)}
                            </span>
                            <span>{priorityLabel(row.priority)}</span>
                            {row.openIssueCount > 0 ? (
                              <span className="tabular-nums">
                                {row.openIssueCount} open
                              </span>
                            ) : null}
                            {row.labels.length > 0
                              ? row.labels.map((label) => (
                                  <span
                                    key={label.id}
                                    className="rounded-full border border-border/50 px-1.5 py-px"
                                  >
                                    {label.name}
                                  </span>
                                ))
                              : null}
                          </div>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
