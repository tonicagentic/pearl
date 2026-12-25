"use client";

import {
  BookOpenIcon,
  ClockIcon,
  FileTextIcon,
  FolderKanbanIcon,
  ProjectsNavIcon,
  LibraryIcon,
  ListTodoIcon,
  Loader2Icon,
  MessageSquareIcon,
  NewChatIcon,
  QuoteIcon,
  SearchIcon,
  ShieldCheckIcon,
  TargetIcon,
  TasksIcon,
  WalletIcon,
  XIcon,
} from "@/components/ui/icons";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type {
  GlobalSearchKind,
  GlobalSearchResult,
} from "@/lib/search/global-search";
import { cn } from "@/lib/utils";

const OPEN_EVENT = "pearl:open-global-search";

export function openGlobalSearch(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_EVENT));
  }
}

type QuickJump = {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly href: string;
  readonly Icon: typeof SearchIcon;
};

const QUICK_JUMPS: readonly QuickJump[] = [
  { id: "new-chat", label: "New chat", detail: "Start a fresh thread", href: "/", Icon: NewChatIcon },
  {
    id: "projects",
    label: "Projects",
    detail: "Workspaces and plans",
    href: "/projects",
    Icon: ProjectsNavIcon,
  },
  { id: "goals", label: "Goals", detail: "Targets and progress", href: "/goals", Icon: TargetIcon },
  { id: "businesses", label: "Businesses", detail: "Entity hubs and compliance", href: "/businesses", Icon: FolderKanbanIcon },
  { id: "tasks", label: "Tasks", detail: "Open loops and reviews", href: "/tasks", Icon: TasksIcon },
  { id: "library", label: "Library", detail: "Documents, files, quotes", href: "/library", Icon: LibraryIcon },
  { id: "wiki", label: "Wiki", detail: "Encrypted procedures", href: "/wiki", Icon: BookOpenIcon },
  { id: "automations", label: "Scheduled Jobs", detail: "Recurring runs", href: "/automations", Icon: ClockIcon },
  { id: "finances", label: "Finances", detail: "Accounts, spend, tax", href: "/finances", Icon: WalletIcon },
  { id: "activity", label: "Activity log", detail: "Approvals, actions & edits", href: "/settings/activity", Icon: ShieldCheckIcon },
];

const KIND_LABEL: Record<GlobalSearchKind, string> = {
  chat: "Chat",
  project: "Project",
  goal: "Goal",
  business: "Business",
  task: "Task",
  note: "Document",
  wiki: "Wiki",
  quote: "Quote",
};

function kindIcon(kind: GlobalSearchKind) {
  switch (kind) {
    case "chat":
      return MessageSquareIcon;
    case "project":
      return FolderKanbanIcon;
    case "goal":
      return TargetIcon;
    case "business":
      return FolderKanbanIcon;
    case "task":
      return ListTodoIcon;
    case "note":
      return FileTextIcon;
    case "wiki":
      return BookOpenIcon;
    case "quote":
      return QuoteIcon;
  }
}

type DisplayItem =
  | { readonly type: "jump"; readonly item: QuickJump }
  | { readonly type: "result"; readonly item: GlobalSearchResult };

/**
 * Global Cmd+K / Ctrl+K command & workspace search dialog.
 * Searches Chats, Projects, Goals, Tasks, Documents, Encrypted Wiki, and Quotes.
 */
export function GlobalSearchDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly GlobalSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setResults([]);
    setError(null);
    setActiveIndex(0);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        const { pathname } = window.location;
        if (pathname === "/docs/api" || pathname.startsWith("/docs/api/")) return;
        event.preventDefault();
        setOpen((prev) => !prev);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setLoading(false);
      setError(null);
      setActiveIndex(0);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const timer = setTimeout(() => {
      void fetch(`/api/search?q=${encodeURIComponent(trimmed)}&limit=30`, {
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) {
            const payload = (await res.json().catch(() => null)) as {
              error?: string;
            } | null;
            throw new Error(payload?.error || "Search failed.");
          }
          return (await res.json()) as { results?: GlobalSearchResult[] };
        })
        .then((data) => {
          setResults(data.results ?? []);
          setActiveIndex(0);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setError(err instanceof Error ? err.message : "Could not search.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const items: readonly DisplayItem[] = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      return QUICK_JUMPS.map((item) => ({ type: "jump", item }));
    }
    return results.map((item) => ({ type: "result", item }));
  }, [query, results]);

  const selectItem = useCallback(
    (entry: DisplayItem) => {
      close();
      router.push(entry.item.href);
    },
    [close, router],
  );

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((idx) => (items.length ? (idx + 1) % items.length : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((idx) =>
        items.length ? (idx - 1 + items.length) % items.length : 0,
      );
    } else if (event.key === "Enter") {
      const target = items[activeIndex];
      if (target) {
        event.preventDefault();
        selectItem(target);
      }
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Search Pearl"
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          {loading ? (
            <Loader2Icon className="size-4 shrink-0 animate-spin text-muted-foreground" />
          ) : (
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search chats, projects, goals, tasks, wiki, notes…"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            autoComplete="off"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <XIcon className="size-3.5" />
            </button>
          ) : null}
          <kbd className="hidden rounded border border-border px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-block">
            ESC
          </kbd>
        </div>

        <div className="max-h-[58vh] overflow-y-auto p-2">
          {error ? (
            <div className="px-3 py-8 text-center text-sm text-destructive">
              {error}
            </div>
          ) : items.length === 0 && !loading ? (
            <div className="px-3 py-10 text-center text-sm text-muted-foreground">
              No matches for “{query.trim()}”.
            </div>
          ) : (
            <div className="space-y-0.5">
              {!query.trim() ? (
                <p className="px-2.5 pb-1 pt-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                  Jump to
                </p>
              ) : null}
              {items.map((entry, idx) => {
                const selected = idx === activeIndex;
                if (entry.type === "jump") {
                  const IconComponent = entry.item.Icon;
                  return (
                    <button
                      key={entry.item.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectItem(entry)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition",
                        selected ? "bg-muted" : "hover:bg-muted/60",
                      )}
                    >
                      <IconComponent className="size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">
                          {entry.item.label}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {entry.item.detail}
                        </div>
                      </div>
                    </button>
                  );
                }

                const IconComponent = kindIcon(entry.item.kind);
                return (
                  <button
                    key={`${entry.item.kind}-${entry.item.id}`}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectItem(entry)}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition",
                      selected ? "bg-muted" : "hover:bg-muted/60",
                    )}
                  >
                    <IconComponent className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">
                          {entry.item.title}
                        </span>
                        <span className="shrink-0 rounded-md bg-muted-foreground/10 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          {KIND_LABEL[entry.item.kind]}
                        </span>
                      </div>
                      {entry.item.snippet ? (
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                          {entry.item.snippet}
                        </p>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          <span>↑↓ Navigate · ↵ Open</span>
          <span>⌘K anywhere</span>
        </div>
      </div>
    </div>
  );
}
