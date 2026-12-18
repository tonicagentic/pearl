"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BriefcaseIcon,
  EllipsisIcon,
  FolderIcon,
  Loader2Icon,
  PlusIcon,
  Trash2Icon,
} from "@/components/ui/icons";
import { useChatShell } from "@/app/_components/chat-shell-context";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { groupSessionsForProjects } from "@/lib/chat/group-sessions";
import { JOB_EXAMPLE_CARDS, jobComposerHref } from "@/lib/chat/job-starters";
import type { ChatListItem, ChatPresence } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

type ProjectOption = {
  readonly id: string;
  readonly name: string;
};

const POLL_MS = 8_000;

function presenceClass(presence: ChatPresence): string | null {
  switch (presence) {
    case "working":
      return "bg-emerald-500";
    case "waiting":
      return "bg-amber-500";
    case "unread":
      return "bg-blue-500";
    default:
      return null;
  }
}

function presenceLabel(presence: ChatPresence): string | null {
  switch (presence) {
    case "working":
      return "Working";
    case "waiting":
      return "Waiting for your reply";
    case "unread":
      return "Unread";
    default:
      return null;
  }
}

function formatUpdated(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

async function readError(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? `Request failed (${response.status}).`;
}

export function JobsHub() {
  const router = useRouter();
  const { activeChatId, removeChat, updateChatTitle } = useChatShell();
  const [jobs, setJobs] = useState<readonly ChatListItem[]>([]);
  const [projects, setProjects] = useState<readonly ProjectOption[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    const response = await fetch("/api/projects", { credentials: "include" });
    if (!response.ok) return;
    const data = (await response.json()) as {
      projects?: { id?: string; name?: string }[];
    };
    setProjects(
      (data.projects ?? [])
        .filter((row): row is { id: string; name: string } =>
          typeof row.id === "string" && typeof row.name === "string",
        )
        .map((row) => ({ id: row.id, name: row.name })),
    );
  }, []);

  const loadJobs = useCallback(async (cursor?: string | null) => {
    const params = new URLSearchParams({ mode: "durable" });
    if (cursor) params.set("cursor", cursor);
    const response = await fetch(`/api/chats?${params.toString()}`, {
      credentials: "include",
    });
    if (response.status === 401 || response.status === 503) {
      setNeedsSignIn(true);
      setJobs([]);
      setNextCursor(null);
      return;
    }
    if (!response.ok) throw new Error(await readError(response));
    const data = (await response.json()) as {
      chats?: ChatListItem[];
      nextCursor?: string | null;
    };
    const page = data.chats ?? [];
    setNeedsSignIn(false);
    setJobs((current) => (cursor ? [...current, ...page] : page));
    setNextCursor(data.nextCursor ?? null);
  }, []);

  const reload = useCallback(async () => {
    setError(null);
    try {
      await Promise.all([loadJobs(null), loadProjects()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load jobs.");
    }
  }, [loadJobs, loadProjects]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await Promise.all([loadJobs(null), loadProjects()]);
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Could not load jobs.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadJobs, loadProjects]);

  const active = jobs.some(
    (job) => job.presence === "working" || job.presence === "waiting",
  );
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      void fetch("/api/chats?mode=durable", { credentials: "include" })
        .then(async (response) => {
          if (!response.ok) return;
          const data = (await response.json()) as { chats?: ChatListItem[] };
          const page = data.chats ?? [];
          setJobs((current) => {
            const fresh = new Set(page.map((job) => job.id));
            return [...page, ...current.filter((job) => !fresh.has(job.id))];
          });
        })
        .catch(() => {});
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [active]);

  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  );
  const grouped = useMemo(
    () => groupSessionsForProjects({ sessions: jobs, projectNames }),
    [jobs, projectNames],
  );

  const rename = async (job: ChatListItem) => {
    const next = window.prompt("Rename job", job.title)?.trim();
    if (!next || next === job.title) return;
    setError(null);
    try {
      const response = await fetch(`/api/chats/${encodeURIComponent(job.id)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: next }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setJobs((current) =>
        current.map((item) => (item.id === job.id ? { ...item, title: next } : item)),
      );
      updateChatTitle(job.id, next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not rename job.");
    }
  };

  const move = async (job: ChatListItem, projectId: string | null) => {
    setError(null);
    try {
      const response = await fetch(`/api/chats/${encodeURIComponent(job.id)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setJobs((current) =>
        current.map((item) => (item.id === job.id ? { ...item, projectId } : item)),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not move job.");
    }
  };

  const remove = async (job: ChatListItem) => {
    setError(null);
    try {
      const response = await fetch(`/api/chats/${encodeURIComponent(job.id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) throw new Error(await readError(response));
      removeChat(job.id);
      setJobs((current) => current.filter((item) => item.id !== job.id));
      if (activeChatId === job.id) router.push("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete job.");
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16 text-muted-foreground">
        <Loader2Icon className="size-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Jobs</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Background sessions Pearl keeps working on after you leave the chat.
          </p>
        </div>
        {needsSignIn ? null : (
          <Button asChild>
            <Link href={jobComposerHref()}>
              <PlusIcon />
              New job
            </Link>
          </Button>
        )}
      </div>

      {error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {needsSignIn ? (
        <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
          Sign in with durable storage configured to start jobs.
        </p>
      ) : jobs.length === 0 ? (
        <JobsEmpty />
      ) : (
        <div className="flex flex-col gap-6">
          {grouped.loose.length > 0 ? (
            <JobSection
              title="Jobs"
              jobs={grouped.loose}
              projects={projects}
              onMove={move}
              onRename={rename}
              onDelete={remove}
            />
          ) : null}
          {grouped.folders.map((folder) => (
            <JobSection
              key={folder.id}
              title={folder.name}
              jobs={folder.sessions}
              projects={projects}
              onMove={move}
              onRename={rename}
              onDelete={remove}
            />
          ))}
          {nextCursor ? (
            <Button
              disabled={loadingMore}
              onClick={() => {
                setLoadingMore(true);
                void loadJobs(nextCursor)
                  .catch((cause) => {
                    setError(cause instanceof Error ? cause.message : "Could not load more jobs.");
                  })
                  .finally(() => setLoadingMore(false));
              }}
              type="button"
              variant="outline"
            >
              {loadingMore ? "Loading…" : "Load more"}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}

function JobsEmpty() {
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-dashed border-border px-6 py-10 text-center">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-muted">
          <BriefcaseIcon className="size-6 text-foreground" />
        </div>
        <h2 className="text-lg font-semibold">Start a background job</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          Research, recurring reviews, and multi-step work keep going after you close the chat.
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {JOB_EXAMPLE_CARDS.map((card) => (
          <li key={card.id}>
            <Link
              className="flex flex-col gap-1 rounded-lg border bg-card px-4 py-3 transition-colors hover:bg-muted/40"
              href={jobComposerHref(card.prompt)}
            >
              <span className="text-sm font-medium">{card.title}</span>
              <span className="text-sm text-muted-foreground">{card.body}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function JobSection({
  jobs,
  onDelete,
  onMove,
  onRename,
  projects,
  title,
}: {
  readonly title: string;
  readonly jobs: readonly ChatListItem[];
  readonly projects: readonly ProjectOption[];
  readonly onRename: (job: ChatListItem) => void;
  readonly onMove: (job: ChatListItem, projectId: string | null) => void;
  readonly onDelete: (job: ChatListItem) => void;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-center gap-2 px-1 text-xs font-medium text-muted-foreground">
        <FolderIcon className="size-3.5" />
        {title}
      </h2>
      <ul className="flex flex-col gap-1">
        {jobs.map((job) => (
          <JobRow
            key={job.id}
            job={job}
            projects={projects}
            onDelete={onDelete}
            onMove={onMove}
            onRename={onRename}
          />
        ))}
      </ul>
    </section>
  );
}

function JobRow({
  job,
  onDelete,
  onMove,
  onRename,
  projects,
}: {
  readonly job: ChatListItem;
  readonly projects: readonly ProjectOption[];
  readonly onRename: (job: ChatListItem) => void;
  readonly onMove: (job: ChatListItem, projectId: string | null) => void;
  readonly onDelete: (job: ChatListItem) => void;
}) {
  const dot = presenceClass(job.presence);
  const label = presenceLabel(job.presence);
  return (
    <li className="group/job flex items-center gap-2 rounded-lg border bg-card pr-2">
      <Link
        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5"
        href={`/chat/${job.id}`}
      >
        {dot ? (
          <span
            aria-label={label ?? undefined}
            className={cn("size-1.5 shrink-0 rounded-full", dot)}
            title={label ?? undefined}
          />
        ) : (
          <span className="size-1.5 shrink-0" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{job.title}</span>
          {job.lastMessagePreview ? (
            <span className="block truncate text-xs text-muted-foreground">
              {job.lastMessagePreview}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {formatUpdated(job.updatedAt)}
        </span>
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button aria-label="Job actions" size="icon-xs" type="button" variant="ghost">
            <EllipsisIcon className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={6}>
          <DropdownMenuItem
            onSelect={() => {
              window.setTimeout(() => onRename(job), 0);
            }}
          >
            Rename
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Move to project</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onSelect={() => onMove(job, null)}>No project</DropdownMenuItem>
              {projects.map((project) => (
                <DropdownMenuItem
                  key={project.id}
                  onSelect={() => onMove(job, project.id)}
                >
                  {project.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => onDelete(job)} variant="destructive">
            <Trash2Icon className="size-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
