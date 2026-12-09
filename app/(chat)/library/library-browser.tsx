"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AgentDirectory } from "@/components/custom-agents/agent-directory";
import { cn } from "@/lib/utils";
import type { ArtifactKind } from "@/lib/library/artifact-kind";
import type { LibraryQuoteDto } from "@/lib/db/library-quotes";
import type { ProjectNoteSummaryDto } from "@/lib/db/project-notes";
import type { AgentTemplateSummary } from "@/lib/custom-agents/template-types";
import { isEditableCanvasPath } from "@/lib/design/file-preview";
import { DeleteArtifactButton } from "./delete-artifact-button";
import { DeleteQuoteButton } from "./delete-quote-button";

export type LibraryItem = {
  readonly pathname: string;
  readonly basename: string;
  readonly size: number;
  readonly uploadedAt: string;
  readonly kind: ArtifactKind;
};

export type LibraryQuoteItem = LibraryQuoteDto;

export type LibraryProjectLink = {
  readonly pathname: string;
  readonly projectId: string;
  readonly projectName: string;
  readonly title: string;
};

export type LibraryProjectOption = {
  readonly id: string;
  readonly name: string;
};

export type LibraryGoalOption = {
  readonly id: string;
  readonly title: string;
  readonly projectId: string | null;
};

type KindFilter =
  | "all"
  | "notes"
  | "files"
  | "images"
  | "quotes"
  | "templates";

type ScopeFilter =
  | "all"
  | "unlinked"
  | { readonly projectId: string }
  | { readonly goalId: string };

/**
 * Client Library browser: search, kind/scope chips, notes + artifacts + quotes.
 */
export function LibraryBrowser({
  initialItems,
  initialQuotes,
  initialNotes = [],
  projectLinks = [],
  projects = [],
  goals = [],
  templates = [],
  artifactsError = null,
  quotesError = null,
  notesError = null,
}: {
  readonly initialItems: readonly LibraryItem[];
  readonly initialQuotes?: readonly LibraryQuoteItem[];
  readonly initialNotes?: readonly ProjectNoteSummaryDto[];
  readonly projectLinks?: readonly LibraryProjectLink[];
  readonly projects?: readonly LibraryProjectOption[];
  readonly goals?: readonly LibraryGoalOption[];
  readonly templates?: readonly AgentTemplateSummary[];
  readonly artifactsError?: string | null;
  readonly quotesError?: string | null;
  readonly notesError?: string | null;
}) {
  const searchParams = useSearchParams();
  const kindParam = searchParams.get("kind");
  const initialKind: KindFilter =
    kindParam === "notes" ||
    kindParam === "files" ||
    kindParam === "images" ||
    kindParam === "quotes" ||
    kindParam === "templates"
      ? kindParam
      : "all";

  const [items, setItems] = useState(initialItems);
  const [quotes, setQuotes] = useState(initialQuotes ?? []);
  const [notes] = useState(initialNotes);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<KindFilter>(initialKind);
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");

  const needle = query.trim().toLowerCase();

  const projectOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const project of projects) byId.set(project.id, project.name);
    for (const link of projectLinks) {
      if (!byId.has(link.projectId)) {
        byId.set(link.projectId, link.projectName);
      }
    }
    return [...byId.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [projectLinks, projects]);

  const linkedPathnames = useMemo(() => {
    const set = new Set<string>();
    for (const link of projectLinks) set.add(link.pathname);
    return set;
  }, [projectLinks]);

  const pathnamesForScope = useMemo(() => {
    if (scopeFilter === "all" || scopeFilter === "unlinked") return null;
    if ("projectId" in scopeFilter) {
      const set = new Set<string>();
      for (const link of projectLinks) {
        if (link.projectId === scopeFilter.projectId) set.add(link.pathname);
      }
      return set;
    }
    const goal = goals.find((row) => row.id === scopeFilter.goalId);
    if (!goal?.projectId) return new Set<string>();
    const set = new Set<string>();
    for (const link of projectLinks) {
      if (link.projectId === goal.projectId) set.add(link.pathname);
    }
    return set;
  }, [goals, projectLinks, scopeFilter]);

  const visibleNotes = useMemo(() => {
    if (
      filter === "files" ||
      filter === "images" ||
      filter === "quotes" ||
      filter === "templates"
    ) {
      return [];
    }
    return notes.filter((note) => {
      if (scopeFilter === "unlinked") {
        if (note.projectId != null || note.goalId != null) return false;
      } else if (typeof scopeFilter === "object" && "projectId" in scopeFilter) {
        if (note.projectId !== scopeFilter.projectId) return false;
      } else if (typeof scopeFilter === "object" && "goalId" in scopeFilter) {
        if (note.goalId !== scopeFilter.goalId) return false;
      }
      if (!needle) return true;
      return (
        note.title.toLowerCase().includes(needle) ||
        (note.projectName?.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [filter, needle, notes, scopeFilter]);

  const visibleArtifacts = useMemo(() => {
    if (
      filter === "quotes" ||
      filter === "templates" ||
      filter === "notes"
    ) {
      return [];
    }
    return items.filter((item) => {
      if (filter === "images" && item.kind !== "image") return false;
      if (filter === "files" && item.kind !== "file") return false;
      if (scopeFilter === "unlinked") {
        if (linkedPathnames.has(item.pathname)) return false;
      } else if (pathnamesForScope) {
        if (!pathnamesForScope.has(item.pathname)) return false;
      }
      if (!needle) return true;
      return item.basename.toLowerCase().includes(needle);
    });
  }, [filter, items, linkedPathnames, needle, pathnamesForScope, scopeFilter]);

  const visibleQuotes = useMemo(() => {
    if (scopeFilter !== "all") return [];
    if (
      filter === "files" ||
      filter === "images" ||
      filter === "templates" ||
      filter === "notes"
    ) {
      return [];
    }
    return quotes.filter((quote) => {
      if (!needle) return true;
      return (
        quote.text.toLowerCase().includes(needle) ||
        (quote.chatTitle?.toLowerCase().includes(needle) ?? false)
      );
    });
  }, [filter, needle, quotes, scopeFilter]);

  const images = visibleArtifacts.filter((item) => item.kind === "image");
  const files = visibleArtifacts.filter((item) => item.kind === "file");
  const showTemplates = filter === "templates" && scopeFilter === "all";

  function removeItem(pathname: string) {
    setItems((current) => current.filter((item) => item.pathname !== pathname));
  }

  function removeQuote(id: string) {
    setQuotes((current) => current.filter((quote) => quote.id !== id));
  }

  const hasAnything =
    items.length > 0 ||
    quotes.length > 0 ||
    notes.length > 0 ||
    templates.length > 0;
  const hasVisible =
    showTemplates ||
    images.length > 0 ||
    files.length > 0 ||
    visibleQuotes.length > 0 ||
    visibleNotes.length > 0;

  if (!hasAnything) {
    return (
      <div className="flex flex-col gap-3">
        {artifactsError ? (
          <div className="rounded-lg border bg-card px-3 py-3 text-sm text-muted-foreground">
            {artifactsError}
          </div>
        ) : null}
        {quotesError ? (
          <div className="rounded-lg border bg-card px-3 py-3 text-sm text-muted-foreground">
            {quotesError}
          </div>
        ) : null}
        {notesError ? (
          <div className="rounded-lg border bg-card px-3 py-3 text-sm text-muted-foreground">
            {notesError}
          </div>
        ) : null}
        <div className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
          Nothing in your library yet. Documents you write, files Pearl saves, and
          quotes from chat all show up here.
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {artifactsError ? (
        <div className="rounded-lg border bg-card px-3 py-3 text-sm text-muted-foreground">
          {artifactsError}
        </div>
      ) : null}
      {quotesError ? (
        <div className="rounded-lg border bg-card px-3 py-3 text-sm text-muted-foreground">
          {quotesError}
        </div>
      ) : null}
      {notesError ? (
        <div className="rounded-lg border bg-card px-3 py-3 text-sm text-muted-foreground">
          {notesError}
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search library"
          aria-label="Search library"
          className="h-9 w-full rounded-md border bg-background px-3 text-sm sm:max-w-xs"
        />
        <div className="flex flex-wrap gap-1 rounded-full bg-muted p-0.5 self-start">
          {(
            [
              ["all", "All"],
              ["notes", "Documents"],
              ["files", "Files"],
              ["images", "Images"],
              ["quotes", "Quotes"],
              ["templates", "Templates"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                filter === value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filter !== "quotes" && filter !== "templates" ? (
        <div className="flex flex-wrap gap-1.5">
          <ScopeChip
            label="All"
            selected={scopeFilter === "all"}
            onClick={() => setScopeFilter("all")}
          />
          <ScopeChip
            label="Unlinked"
            selected={scopeFilter === "unlinked"}
            onClick={() => setScopeFilter("unlinked")}
          />
          {projectOptions.map((project) => (
            <ScopeChip
              key={`project:${project.id}`}
              label={project.name}
              selected={
                typeof scopeFilter === "object" &&
                "projectId" in scopeFilter &&
                scopeFilter.projectId === project.id
              }
              onClick={() => setScopeFilter({ projectId: project.id })}
            />
          ))}
          {goals.map((goal) => (
            <ScopeChip
              key={`goal:${goal.id}`}
              label={goal.title}
              selected={
                typeof scopeFilter === "object" &&
                "goalId" in scopeFilter &&
                scopeFilter.goalId === goal.id
              }
              onClick={() => setScopeFilter({ goalId: goal.id })}
            />
          ))}
        </div>
      ) : null}

      {showTemplates ? (
        <AgentDirectory
          description="Add a ready-made role into one of your projects."
          heading="Agent templates"
          templates={templates}
        />
      ) : null}

      {!hasVisible ? (
        <div className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
          No matches.
        </div>
      ) : null}

      {visibleNotes.length > 0 ? (
        <section className="flex flex-col gap-2">
          {filter === "all" ? (
            <h2 className="text-sm font-medium text-muted-foreground">Documents</h2>
          ) : null}
          <ul className="flex flex-col gap-2">
            {visibleNotes.map((note) => (
              <li
                key={note.id}
                className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">
                    {note.title}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Updated{" "}
                    {new Date(note.updatedAt).toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}
                    {note.projectName ? ` · ${note.projectName}` : null}
                  </span>
                </div>
                <Link
                  className="rounded-md border px-2.5 py-1 text-sm hover:bg-accent"
                  href={`/library/notes/${encodeURIComponent(note.id)}`}
                >
                  Open
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {visibleQuotes.length > 0 ? (
        <section className="flex flex-col gap-2">
          {filter === "all" ? (
            <h2 className="text-sm font-medium text-muted-foreground">Quotes</h2>
          ) : null}
          <ul className="flex flex-col gap-2">
            {visibleQuotes.map((quote) => (
              <li
                key={quote.id}
                className="flex flex-col gap-3 rounded-lg border bg-card px-4 py-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1.5">
                  <blockquote className="border-muted-foreground/30 text-sm leading-6 wrap-break-word border-s-2 ps-3 whitespace-pre-wrap">
                    {quote.text}
                  </blockquote>
                  <span className="text-xs text-muted-foreground">
                    Saved{" "}
                    {new Date(quote.createdAt).toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                    {quote.chatTitle ? ` · ${quote.chatTitle}` : null}
                  </span>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2 text-sm">
                  {quote.chatId ? (
                    <a
                      className="rounded-md border px-2.5 py-1 hover:bg-accent"
                      href={
                        quote.messageId
                          ? `/chat/${quote.chatId}#quote-${quote.messageId}`
                          : `/chat/${quote.chatId}`
                      }
                    >
                      Open chat
                    </a>
                  ) : null}
                  <DeleteQuoteButton
                    quoteId={quote.id}
                    onDeleted={() => removeQuote(quote.id)}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {images.length > 0 ? (
        <section className="flex flex-col gap-2">
          {filter === "all" ? (
            <h2 className="text-sm font-medium text-muted-foreground">Images</h2>
          ) : null}
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {images.map((item) => (
              <li
                key={item.pathname}
                className="overflow-hidden rounded-lg border bg-card"
              >
                <a
                  href={`/api/artifacts/content?pathname=${encodeURIComponent(item.pathname)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block aspect-square bg-muted"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/artifacts/content?pathname=${encodeURIComponent(item.pathname)}`}
                    alt={item.basename}
                    className="size-full object-cover"
                  />
                </a>
                <div className="flex flex-col gap-2 px-3 py-2">
                  <span className="truncate text-xs font-medium">
                    {item.basename}
                  </span>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <a
                      className="rounded-md border px-2 py-0.5 hover:bg-accent"
                      href={`/api/artifacts/content?pathname=${encodeURIComponent(item.pathname)}&download=1`}
                    >
                      Download
                    </a>
                    <DeleteArtifactButton
                      pathname={item.pathname}
                      onDeleted={() => removeItem(item.pathname)}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {files.length > 0 ? (
        <section className="flex flex-col gap-2">
          {filter === "all" ? (
            <h2 className="text-sm font-medium text-muted-foreground">Files</h2>
          ) : null}
          <ul className="flex flex-col gap-2">
            {files.map((item) => (
              <li
                key={item.pathname}
                className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">
                    {item.basename}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatSize(item.size)} · synced{" "}
                    {new Date(item.uploadedAt).toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-sm">
                  {isEditableCanvasPath(item.basename) ? (
                    <Link
                      className="rounded-md border px-2.5 py-1 hover:bg-accent"
                      href={`/library/files?pathname=${encodeURIComponent(item.pathname)}`}
                    >
                      Edit
                    </Link>
                  ) : (
                    <a
                      className="rounded-md border px-2.5 py-1 hover:bg-accent"
                      href={`/api/artifacts/content?pathname=${encodeURIComponent(item.pathname)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open
                    </a>
                  )}
                  <a
                    className="rounded-md border px-2.5 py-1 hover:bg-accent"
                    href={`/api/artifacts/content?pathname=${encodeURIComponent(item.pathname)}&download=1`}
                  >
                    Download
                  </a>
                  <DeleteArtifactButton
                    pathname={item.pathname}
                    onDeleted={() => removeItem(item.pathname)}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function ScopeChip({
  label,
  selected,
  onClick,
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full px-3 py-1 text-xs font-medium transition-colors",
        selected
          ? "bg-foreground text-background"
          : "bg-muted text-foreground hover:bg-muted/80",
      )}
    >
      {label}
    </button>
  );
}

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
