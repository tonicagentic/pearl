"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { CreateAgentForm } from "@/app/(chat)/agents/create-agent-form";
import { AgentAccentMark } from "@/components/custom-agents/agent-identity-pill";
import { AgentDirectory } from "@/components/custom-agents/agent-directory";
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
import type { ProjectUpdateDto } from "@/lib/db/project-updates";

type ProjectProps = {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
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
  project,
  agents,
  templates,
  files,
  chats,
  pins,
  labels: initialLabels,
  catalog,
  updates: initialUpdates,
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
}) {
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [instructions, setInstructions] = useState(project.instructions);
  const [fileTitle, setFileTitle] = useState("");
  const [repoFullName, setRepoFullName] = useState("");
  const [labelDraft, setLabelDraft] = useState("");
  const [updateDraft, setUpdateDraft] = useState("");
  const [labels, setLabels] = useState(initialLabels);
  const [updates, setUpdates] = useState(initialUpdates);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    setLabels(initialLabels);
  }, [initialLabels]);
  useEffect(() => {
    setUpdates(initialUpdates);
  }, [initialUpdates]);
  const assignedIds = new Set(labels.map((label) => label.id));
  const available = catalog.filter((label) => !assignedIds.has(label.id));

  return (
    <div className="flex flex-col gap-8">
      {error ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <section className="flex flex-col gap-3 rounded-lg border bg-card p-3">
        <h1 className="text-lg font-semibold">Project</h1>
        <Input
          maxLength={120}
          onChange={(event) => setName(event.target.value)}
          value={name}
        />
        <Textarea
          className="min-h-28"
          maxLength={20_000}
          onChange={(event) => setInstructions(event.target.value)}
          placeholder="Instructions for every chat in this project"
          value={instructions}
        />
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
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={pending || !name.trim()}
            onClick={() => {
              setError(null);
              startTransition(async () => {
                try {
                  await updateProjectAction({
                    projectId: project.id,
                    name,
                    instructions,
                  });
                  router.refresh();
                } catch (cause) {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not save the project.",
                  );
                }
              });
            }}
            size="sm"
            type="button"
          >
            Save
          </Button>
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
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Updates</h2>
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
                <p className="text-sm whitespace-pre-wrap">{row.body}</p>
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

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Agents</h2>
        {agents.length === 0 ? (
          <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
            No agents yet. Every project should have a manager — refresh or
            recreate the project if this looks wrong.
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
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Repos</h2>
        </div>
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
            No repos linked yet. Link a GitHub repo to make this project the
            coding workspace.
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
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Files</h2>
        </div>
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
          <Button disabled={pending || !fileTitle.trim()} size="sm" type="submit">
            New file
          </Button>
        </form>
        {files.length === 0 ? (
          <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
            No files yet. Create one here, link from the Library, or ask Pearl
            in Plan mode.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {files.map((row) => (
              <li
                className="flex items-center justify-between gap-3 px-3 py-3"
                key={row.id}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{row.title}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {row.pathname.split("/").pop()}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Chats</h2>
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
                  <div className="truncate text-sm font-medium">{row.title}</div>
                  <span className="text-xs text-muted-foreground">Open</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
