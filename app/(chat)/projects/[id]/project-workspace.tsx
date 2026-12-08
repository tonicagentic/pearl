"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import {
  assignProjectLabelAction,
  createProjectChatAction,
  createProjectLabelAction,
  createProjectUpdateAction,
  deleteProjectAction,
  linkProjectPinAction,
  saveProjectFileAction,
  unassignProjectLabelAction,
  unlinkProjectPinAction,
  updateProjectAction,
} from "@/app/actions/projects";
import { createGoalAction } from "@/app/actions/goals";
import { createNoteAction } from "@/app/actions/notes";
import { CreateAgentForm } from "@/app/(chat)/agents/create-agent-form";
import { AgentAccentMark } from "@/components/custom-agents/agent-identity-pill";
import { AgentDirectory } from "@/components/custom-agents/agent-directory";
import { GoalRow, type GoalRowData } from "@/components/goals/goal-row";
import { ProjectMark } from "@/components/projects/project-mark";
import {
  PROJECT_PRIORITY_OPTIONS,
  PROJECT_STATUS_OPTIONS,
} from "@/components/projects/project-property-meta";
import { DatePill, PropertyPill } from "@/components/projects/property-pill";
import { WorkspaceTabs } from "@/components/projects/workspace-tabs";
import { TaskQuickAdd } from "@/components/tasks/task-quick-add";
import { TaskRow, type TaskRowIssue } from "@/components/tasks/task-row";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { AgentTemplateSummary } from "@/lib/custom-agents/template-types";
import type {
  AgentMarkBrows,
  AgentMarkGaze,
  AgentMarkShape,
  AgentMarkTalk,
} from "@/lib/custom-agents/mark";
import type { ProjectLabelDto } from "@/lib/db/project-labels";
import type { ProjectNoteSummaryDto } from "@/lib/db/project-notes";
import type { ProjectUpdateDto } from "@/lib/db/project-updates";
import type {
  ProjectLabelColor,
  ProjectPriority,
  ProjectStatus,
} from "@/lib/db/schema";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "tasks", label: "Tasks" },
  { id: "goals", label: "Goals" },
  { id: "notes", label: "Notes" },
  { id: "updates", label: "Updates" },
  { id: "sources", label: "Sources" },
  { id: "chats", label: "Chats" },
] as const;

type ProjectTab = (typeof TABS)[number]["id"];

function isProjectTab(value: string | null): value is ProjectTab {
  return TABS.some((tab) => tab.id === value);
}

type ProjectProps = {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
  readonly status: ProjectStatus;
  readonly priority: ProjectPriority;
  readonly startDate: string | null;
  readonly targetDate: string | null;
  readonly iconKey: string | null;
  readonly color: ProjectLabelColor | null;
};

type AgentProps = {
  readonly id: string;
  readonly name: string;
  readonly role: "manager" | "member";
  readonly instructions: string;
  readonly accent: string;
  readonly markShape: AgentMarkShape;
  readonly markTalk: AgentMarkTalk;
  readonly markBrows: AgentMarkBrows;
  readonly markGaze: AgentMarkGaze;
  readonly chatId: string;
};

type FileProps = {
  readonly id: string;
  readonly title: string;
  readonly pathname: string;
  readonly updatedAt: string;
};

type ChatProps = {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
};

type PinProps = {
  readonly id: string;
  readonly fullName: string;
  readonly vercelProjectId: string | null;
};

export function ProjectWorkspace({
  project: initialProject,
  agents,
  templates,
  files,
  chats,
  pins,
  labels: initialLabels,
  catalog,
  updates: initialUpdates,
  issues,
  goals: initialGoals,
  notes: initialNotes,
}: {
  readonly project: ProjectProps;
  readonly agents: readonly AgentProps[];
  readonly templates: readonly AgentTemplateSummary[];
  readonly files: readonly FileProps[];
  readonly chats: readonly ChatProps[];
  readonly pins: readonly PinProps[];
  readonly labels: readonly ProjectLabelDto[];
  readonly catalog: readonly ProjectLabelDto[];
  readonly updates: readonly ProjectUpdateDto[];
  readonly issues: readonly TaskRowIssue[];
  readonly goals: readonly GoalRowData[];
  readonly notes: readonly ProjectNoteSummaryDto[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: ProjectTab = isProjectTab(tabParam) ? tabParam : "overview";

  const [project, setProject] = useState(initialProject);
  const [name, setName] = useState(initialProject.name);
  const [instructions, setInstructions] = useState(
    initialProject.instructions,
  );
  const [fileTitle, setFileTitle] = useState("");
  const [repoFullName, setRepoFullName] = useState("");
  const [labelDraft, setLabelDraft] = useState("");
  const [updateDraft, setUpdateDraft] = useState("");
  const [goalTitle, setGoalTitle] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [labels, setLabels] = useState(initialLabels);
  const [updates, setUpdates] = useState(initialUpdates);
  const [goals, setGoals] = useState(initialGoals);
  const [notes, setNotes] = useState(initialNotes);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setProject(initialProject);
    setName(initialProject.name);
    setInstructions(initialProject.instructions);
  }, [initialProject]);
  useEffect(() => {
    setLabels(initialLabels);
  }, [initialLabels]);
  useEffect(() => {
    setUpdates(initialUpdates);
  }, [initialUpdates]);
  useEffect(() => {
    setGoals(initialGoals);
  }, [initialGoals]);
  useEffect(() => {
    setNotes(initialNotes);
  }, [initialNotes]);

  const assignedIds = new Set(labels.map((label) => label.id));
  const available = catalog.filter((label) => !assignedIds.has(label.id));
  const openIssues = issues.filter((row) => row.status === "open");
  const doneGoals = goals.filter((row) => row.status === "done");
  const activeGoals = goals.filter((row) => row.status === "active");

  const setTab = (next: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "overview") params.delete("tab");
    else params.set("tab", next);
    const qs = params.toString();
    router.replace(
      qs ? `/projects/${project.id}?${qs}` : `/projects/${project.id}`,
      { scroll: false },
    );
  };

  const patchProject = (
    input: Parameters<typeof updateProjectAction>[0] extends infer T
      ? Omit<Extract<T, object>, "projectId">
      : never,
  ) => {
    setError(null);
    startTransition(async () => {
      try {
        const row = await updateProjectAction({
          projectId: project.id,
          ...input,
        });
        setProject((current) => ({
          ...current,
          name: row.name,
          instructions: row.instructions,
          status: row.status,
          priority: row.priority,
          startDate: row.startDate,
          targetDate: row.targetDate,
          iconKey: row.iconKey ?? null,
          color: row.color ?? null,
        }));
        router.refresh();
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not save the project.",
        );
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <header className="sticky top-0 z-10 -mx-1 space-y-3 border-b border-border/70 bg-background/95 px-1 pb-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="flex items-start gap-3">
          <ProjectMark
            name={name || project.name}
            iconKey={project.iconKey}
            color={project.color}
            size="lg"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <Input
              className="h-9 border-transparent bg-transparent px-0 text-lg font-semibold shadow-none focus-visible:border-border focus-visible:bg-background focus-visible:px-2"
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
              onBlur={() => {
                if (name.trim() && name.trim() !== project.name) {
                  patchProject({ name: name.trim() });
                }
              }}
              value={name}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <PropertyPill
                label="Status"
                value={project.status}
                options={PROJECT_STATUS_OPTIONS}
                disabled={pending}
                onChange={(next) => {
                  const status = next as ProjectStatus;
                  setProject((current) => ({ ...current, status }));
                  patchProject(
                    status === "ongoing"
                      ? { status, targetDate: null }
                      : { status },
                  );
                }}
              />
              <PropertyPill
                label="Priority"
                value={project.priority}
                options={PROJECT_PRIORITY_OPTIONS}
                disabled={pending}
                onChange={(next) => {
                  const priority = next as ProjectPriority;
                  setProject((current) => ({ ...current, priority }));
                  patchProject({ priority });
                }}
              />
              <DatePill
                label="Start"
                value={project.startDate}
                disabled={pending}
                onChange={(startDate) => {
                  setProject((current) => ({ ...current, startDate }));
                  patchProject({ startDate });
                }}
              />
              {project.status !== "ongoing" ? (
                <DatePill
                  label="Target"
                  value={project.targetDate}
                  disabled={pending}
                  onChange={(targetDate) => {
                    setProject((current) => ({ ...current, targetDate }));
                    patchProject({ targetDate });
                  }}
                />
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-1.5">
            <Button
              disabled={pending}
              onClick={() => {
                setError(null);
                startTransition(async () => {
                  try {
                    const chat = await createProjectChatAction({
                      projectId: project.id,
                    });
                    router.push(`/chat/${chat.id}`);
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not start a chat.",
                    );
                  }
                });
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              New chat
            </Button>
            <Button
              disabled={pending}
              onClick={() => {
                if (!window.confirm(`Delete project “${project.name}”?`)) return;
                setError(null);
                startTransition(async () => {
                  try {
                    await deleteProjectAction({ projectId: project.id });
                    router.push("/projects");
                    router.refresh();
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not delete the project.",
                    );
                  }
                });
              }}
              size="sm"
              type="button"
              variant="ghost"
            >
              Delete
            </Button>
          </div>
        </div>
        <WorkspaceTabs tabs={TABS} value={tab} onChange={setTab} />
      </header>

      {tab === "overview" ? (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Instructions
            </p>
            <Textarea
              className="min-h-28"
              maxLength={20_000}
              onChange={(event) => setInstructions(event.target.value)}
              onBlur={() => {
                if (instructions !== project.instructions) {
                  patchProject({ instructions });
                }
              }}
              placeholder="Instructions for every chat in this project"
              value={instructions}
            />
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Labels
            </p>
            <div className="flex flex-wrap gap-1.5">
              {labels.length === 0 ? (
                <span className="text-sm text-muted-foreground">No labels</span>
              ) : (
                labels.map((label) => (
                  <button
                    className="rounded-full border border-border/60 bg-muted/60 px-2.5 py-1 text-xs text-foreground hover:bg-muted"
                    key={label.id}
                    onClick={() => {
                      setError(null);
                      startTransition(async () => {
                        try {
                          const next = await unassignProjectLabelAction({
                            projectId: project.id,
                            labelId: label.id,
                          });
                          setLabels(next);
                          router.refresh();
                        } catch (cause) {
                          setError(
                            cause instanceof Error
                              ? cause.message
                              : "Could not remove label.",
                          );
                        }
                      });
                    }}
                    type="button"
                  >
                    {label.name} ×
                  </button>
                ))
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {available.slice(0, 8).map((label) => (
                <Button
                  disabled={pending}
                  key={label.id}
                  onClick={() => {
                    setError(null);
                    startTransition(async () => {
                      try {
                        const next = await assignProjectLabelAction({
                          projectId: project.id,
                          labelId: label.id,
                        });
                        setLabels(next);
                        router.refresh();
                      } catch (cause) {
                        setError(
                          cause instanceof Error
                            ? cause.message
                            : "Could not add label.",
                        );
                      }
                    });
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  + {label.name}
                </Button>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                maxLength={40}
                onChange={(event) => setLabelDraft(event.target.value)}
                placeholder="New label name"
                value={labelDraft}
              />
              <Button
                disabled={pending || !labelDraft.trim()}
                onClick={() => {
                  const trimmed = labelDraft.trim();
                  if (!trimmed) return;
                  setError(null);
                  startTransition(async () => {
                    try {
                      const next = await createProjectLabelAction({
                        name: trimmed,
                        projectId: project.id,
                      });
                      setLabels(next);
                      setLabelDraft("");
                      router.refresh();
                    } catch (cause) {
                      setError(
                        cause instanceof Error
                          ? cause.message
                          : "Could not create label.",
                      );
                    }
                  });
                }}
                size="sm"
                type="button"
              >
                Add label
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-medium">Agents</h2>
            {agents.length === 0 ? (
              <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
                No agents yet.
              </p>
            ) : (
              <ul className="divide-y rounded-lg border bg-card">
                {agents.map((row) => (
                  <li key={row.id}>
                    <Link
                      className="flex items-center justify-between gap-3 px-3 py-3 hover:bg-muted/40"
                      href={`/chat/${row.chatId}`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <AgentAccentMark
                          accent={row.accent}
                          markShape={row.markShape}
                          markTalk={row.markTalk}
                          markBrows={row.markBrows}
                          markGaze={row.markGaze}
                          size="md"
                          motion="off"
                          eyeMotion="off"
                        />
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
                      <span className="text-xs text-muted-foreground">Open</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <CreateAgentForm
              defaultProjectId={project.id}
              projects={[{ id: project.id, name: project.name }]}
            />
            <AgentDirectory
              description="Add a ready-made role into this project."
              heading="Add from templates"
              projectId={project.id}
              templates={templates}
            />
          </div>
        </section>
      ) : null}

      {tab === "tasks" ? (
        <section className="flex flex-col gap-3">
          <TaskQuickAdd projectId={project.id} placeholder="Add a project task…" />
          {openIssues.length === 0 ? (
            <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
              No open tasks on this project.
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
          {issues.some((row) => row.status === "resolved") ? (
            <details className="rounded-lg border bg-card">
              <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted-foreground">
                Resolved (
                {issues.filter((row) => row.status === "resolved").length})
              </summary>
              <ul>
                {issues
                  .filter((row) => row.status === "resolved")
                  .map((issue) => (
                    <TaskRow
                      key={issue.id}
                      issue={issue}
                      href={`/tasks/${issue.id}`}
                    />
                  ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}

      {tab === "goals" ? (
        <section className="flex flex-col gap-3">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const trimmed = goalTitle.trim();
              if (!trimmed) return;
              setError(null);
              startTransition(async () => {
                try {
                  const goal = await createGoalAction({
                    title: trimmed,
                    projectId: project.id,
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
                  setGoalTitle("");
                  router.refresh();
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
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              placeholder="New goal…"
              maxLength={200}
            />
            <Button
              disabled={pending || !goalTitle.trim()}
              size="sm"
              type="submit"
            >
              Add
            </Button>
          </form>
          {activeGoals.length === 0 && doneGoals.length === 0 ? (
            <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
              No goals on this project yet.
            </p>
          ) : null}
          {activeGoals.length > 0 ? (
            <ul className="rounded-lg border bg-card">
              {activeGoals.map((goal) => (
                <GoalRow key={goal.id} goal={goal} />
              ))}
            </ul>
          ) : null}
          {doneGoals.length > 0 ? (
            <details className="rounded-lg border bg-card" open={false}>
              <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted-foreground">
                Done ({doneGoals.length})
              </summary>
              <ul>
                {doneGoals.map((goal) => (
                  <GoalRow key={goal.id} goal={goal} />
                ))}
              </ul>
            </details>
          ) : null}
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
                    projectId: project.id,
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

      {tab === "updates" ? (
        <section className="flex flex-col gap-3">
          <div className="flex gap-2">
            <Textarea
              className="min-h-16"
              maxLength={4000}
              onChange={(event) => setUpdateDraft(event.target.value)}
              placeholder="Add an update…"
              value={updateDraft}
            />
            <Button
              className="self-end"
              disabled={pending || !updateDraft.trim()}
              onClick={() => {
                const body = updateDraft.trim();
                if (!body) return;
                setError(null);
                startTransition(async () => {
                  try {
                    const update = await createProjectUpdateAction({
                      projectId: project.id,
                      body,
                    });
                    setUpdates((current) => [update, ...current]);
                    setUpdateDraft("");
                    router.refresh();
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not post update.",
                    );
                  }
                });
              }}
              size="sm"
              type="button"
            >
              Post
            </Button>
          </div>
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
                    {row.goalTitle ? `${row.goalTitle} · ` : null}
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

      {tab === "sources" ? (
        <section className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-medium">Repos</h2>
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const trimmed = repoFullName.trim();
                const [owner, repoName] = trimmed.split("/");
                if (!owner || !repoName) {
                  setError("Use owner/name, e.g. vercel/next.js");
                  return;
                }
                setError(null);
                startTransition(async () => {
                  try {
                    await linkProjectPinAction({
                      projectId: project.id,
                      owner: owner.trim(),
                      name: repoName.trim(),
                      fullName: trimmed,
                    });
                    setRepoFullName("");
                    router.refresh();
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not link the repo.",
                    );
                  }
                });
              }}
            >
              <Input
                className="max-w-xs"
                onChange={(event) => setRepoFullName(event.target.value)}
                placeholder="owner/name"
                required
                value={repoFullName}
              />
              <Button
                disabled={pending || !repoFullName.trim()}
                size="sm"
                type="submit"
              >
                Link repo
              </Button>
            </form>
            {pins.length === 0 ? (
              <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
                No repos linked yet.
              </p>
            ) : (
              <ul className="divide-y rounded-lg border bg-card">
                {pins.map((pin) => (
                  <li
                    className="flex items-center justify-between gap-3 px-3 py-3"
                    key={pin.id}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">
                        {pin.fullName}
                      </div>
                      {pin.vercelProjectId ? (
                        <div className="truncate text-xs text-muted-foreground">
                          Vercel linked
                        </div>
                      ) : null}
                    </div>
                    <Button
                      disabled={pending}
                      onClick={() => {
                        setError(null);
                        startTransition(async () => {
                          try {
                            await unlinkProjectPinAction({
                              projectId: project.id,
                              pinId: pin.id,
                            });
                            router.refresh();
                          } catch (cause) {
                            setError(
                              cause instanceof Error
                                ? cause.message
                                : "Could not unlink the repo.",
                            );
                          }
                        });
                      }}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Unlink
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-medium">Files</h2>
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                setError(null);
                startTransition(async () => {
                  try {
                    await saveProjectFileAction({
                      projectId: project.id,
                      title: fileTitle,
                      markdown: `# ${fileTitle.trim()}\n\n`,
                    });
                    setFileTitle("");
                    router.refresh();
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not create the file.",
                    );
                  }
                });
              }}
            >
              <Input
                className="max-w-xs"
                maxLength={200}
                onChange={(event) => setFileTitle(event.target.value)}
                placeholder="New file title"
                required
                value={fileTitle}
              />
              <Button
                disabled={pending || !fileTitle.trim()}
                size="sm"
                type="submit"
              >
                New file
              </Button>
            </form>
            {files.length === 0 ? (
              <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
                No files yet.
              </p>
            ) : (
              <ul className="divide-y rounded-lg border bg-card">
                {files.map((row) => (
                  <li
                    className="flex items-center justify-between gap-3 px-3 py-3"
                    key={row.id}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">
                        {row.title}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {row.pathname.split("/").pop()}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : null}

      {tab === "chats" ? (
        <section className="flex flex-col gap-3">
          <div className="flex justify-end">
            <Button
              disabled={pending}
              onClick={() => {
                setError(null);
                startTransition(async () => {
                  try {
                    const chat = await createProjectChatAction({
                      projectId: project.id,
                    });
                    router.push(`/chat/${chat.id}`);
                  } catch (cause) {
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not start a chat.",
                    );
                  }
                });
              }}
              size="sm"
              type="button"
            >
              New chat
            </Button>
          </div>
          {chats.length === 0 ? (
            <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
              No chats in this project yet.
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
