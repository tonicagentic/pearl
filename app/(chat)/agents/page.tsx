import type { Metadata } from "next";
import Link from "next/link";
import { BotIcon, SparklesIcon } from "@/components/ui/icons";
import { Suspense } from "react";

import { AddTemplateButton } from "@/components/custom-agents/add-template-button";
import { HubAgentSettingsButton } from "@/components/custom-agents/hub-agent-settings-button";
import { BUILTIN_SPECIALISTS } from "@/lib/builtin-specialists/catalog";
import { listAgentTemplates } from "@/lib/custom-agents/templates";
import { ensureUserForPrincipal } from "@/lib/db/issues";
import { listCustomAgents } from "@/lib/custom-agents/store";
import { listProjects } from "@/lib/db/projects";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

import { CreateAgentForm } from "./create-agent-form";

export const metadata: Metadata = {
  title: "Agents" };

export default function AgentsPage() {
  return (
 <div className="flex min-h-0 flex-1 flex-col">
 <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
 <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
          <header>
 <h1 className="text-lg font-semibold">Agents</h1>
 <p className="text-sm text-muted-foreground">
              Pearl specialists for focused work, plus durable teammates
              scoped to a project. Connected agents under Settings are
              separate.
            </p>
          </header>
          <Suspense
            fallback={
 <p className="text-sm text-muted-foreground">Loading agents…</p>
            }
          >
            <ResolvedAgents />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function ResolvedAgents() {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);

  if (!viewer || setup.storageMode !== "database") {
    return (
 <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Sign in with durable storage configured to manage agents.
      </p>
    );
  }

  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email } });

  const [agents, projects, templates] = await Promise.all([
    listCustomAgents(viewer.id),
    listProjects(viewer.id),
    listAgentTemplates(viewer.id) ]);

  const featured = templates
    .filter((row) => row.featured)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  type AgentRow = (typeof agents)[number];
  const byProject = new Map<
    string,
    { name: string; agents: AgentRow[] }
  >();
  for (const project of projects) {
    byProject.set(project.id, { name: project.name, agents: [] });
  }
  for (const agent of agents) {
    const bucket = byProject.get(agent.projectId);
    if (bucket) {
      bucket.agents.push(agent);
    } else {
      byProject.set(agent.projectId, {
        name: agent.projectName ?? "Project",
        agents: [agent] });
    }
  }

  const groups = [...byProject.entries()].sort((a, b) =>
    a[1].name.localeCompare(b[1].name),
  );
  const projectOptions = projects.map((row) => ({
    id: row.id,
    name: row.name }));

  return (
    <>
 <section className="flex flex-col gap-3">
 <h2 className="text-sm font-semibold">Pearl specialists</h2>
 <p className="text-sm text-muted-foreground">
          Built-in roles with many chats each — open a specialist to see its
          sessions or start a new one.
        </p>
 <ul className="divide-y rounded-lg border bg-card">
          {BUILTIN_SPECIALISTS.map((row) => (
            <li key={row.slug}>
              <Link
                className="flex items-center justify-between gap-3 px-3 py-3 hover:bg-muted/40"
                href={`/agents/specialists/${row.slug}`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <SparklesIcon className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {row.label}
                    </div>
                    <div className="line-clamp-2 text-xs text-muted-foreground">
                      {row.description}
                    </div>
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">Open</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

 <section className="flex flex-col gap-3">
 <h2 className="text-sm font-semibold">Your agents</h2>
        {agents.length === 0 ? (
 <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
            No agents yet. Add a suggested role below, or create your own.
          </p>
        ) : (
 <div className="flex flex-col gap-5">
            {groups.map(([projectId, group]) =>
              group.agents.length === 0 ? null : (
 <div key={projectId} className="flex flex-col gap-2">
 <div className="flex items-center justify-between gap-2">
 <h3 className="text-xs font-medium text-muted-foreground">
                      {group.name}
                    </h3>
                    <Link
 className="text-xs text-muted-foreground hover:text-foreground"
                      href={`/projects/${projectId}`}
                    >
                      Open project
                    </Link>
                  </div>
 <ul className="divide-y rounded-lg border bg-card">
                    {group.agents.map((row) => (
                      <li
                        key={row.id}
                        className="flex items-center gap-1 px-1 py-1"
                      >
                        <Link
                          className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-md px-2 py-2 hover:bg-muted/40"
                          href={`/chat/${row.chatId}`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <BotIcon className="size-4 shrink-0 text-muted-foreground" />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">
                                {row.name}
                                {row.role === "manager" ? (
                                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                                    Manager
                                  </span>
                                ) : null}
                              </div>
                              <div className="truncate text-xs text-muted-foreground">
                                {row.instructions.trim()
                                  ? row.instructions.trim().slice(0, 120)
                                  : "No instructions yet"}
                              </div>
                            </div>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            Open
                          </span>
                        </Link>
                        <HubAgentSettingsButton
                          agent={{
                            id: row.id,
                            name: row.name,
                            instructions: row.instructions,
                          }}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ),
            )}
          </div>
        )}
      </section>

 <section className="flex flex-col gap-3">
 <h2 className="text-sm font-semibold">Suggested agents</h2>
 <p className="text-sm text-muted-foreground">
          Ready-made durable roles. Add one into a project to open its thread.
        </p>
        {featured.length === 0 ? (
 <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
            No suggested agents yet.
          </p>
        ) : (
 <ul className="divide-y rounded-lg border bg-card">
            {featured.map((row) => (
              <li
                key={row.slug}
 className="flex items-center gap-3 px-3 py-3"
              >
 <div className="flex min-w-0 flex-1 items-center gap-2.5">
 <BotIcon className="size-4 shrink-0 text-muted-foreground" />
 <div className="min-w-0">
 <div className="truncate text-sm font-medium">
                      {row.name}
 <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        {row.category}
                      </span>
                    </div>
 <div className="line-clamp-2 text-xs text-muted-foreground">
                      {row.description}
                    </div>
                  </div>
                </div>
                <AddTemplateButton
                  addedChatId={row.addedChatId}
                  slug={row.slug}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

 <section className="flex flex-col gap-3">
 <h2 className="text-sm font-semibold">Add your own</h2>
        <CreateAgentForm projects={projectOptions} />
      </section>
    </>
  );
}
