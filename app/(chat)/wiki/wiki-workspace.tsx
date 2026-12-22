"use client";

import {
  DownloadIcon,
  HistoryIcon,
  SparklesIcon,
  Trash2Icon,
} from "@/components/ui/icons";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WikiPageDto, WikiPageMetaDto } from "@/lib/db/wiki";

import { WikiChildLinks, WikiTree } from "./wiki-tree";
import { WikiHistorySheet } from "./wiki-history-sheet";

const WikiEditor = dynamic(
  () => import("./wiki-editor").then((m) => m.WikiEditor),
  {
    ssr: false,
    loading: () => (
      <div className="text-muted-foreground flex min-h-[12rem] items-center justify-center text-sm">
        Loading editor…
      </div>
    ),
  },
);

const SAVE_DEBOUNCE_MS = 1500;

export function WikiWorkspace({
  initialPageId = null,
  initialPages,
  initialPage = null,
}: {
  readonly initialPageId?: string | null;
  readonly initialPages?: readonly WikiPageMetaDto[];
  readonly initialPage?: WikiPageDto | null;
}) {
  const router = useRouter();
  const seeded = Boolean(initialPages);
  const [pages, setPages] = useState<WikiPageMetaDto[]>(() =>
    initialPages ? [...initialPages] : [],
  );
  const [page, setPage] = useState<WikiPageDto | null>(initialPage);
  const [title, setTitle] = useState(initialPage?.title ?? "");
  const [markdown, setMarkdown] = useState(initialPage?.markdown ?? "");
  const [trashMode, setTrashMode] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(seeded);
  const [historyOpen, setHistoryOpen] = useState(false);
  const versionRef = useRef(initialPage?.version ?? 1);
  const skipNextSave = useRef(Boolean(initialPage));

  const refreshTree = useCallback(async (trash = trashMode) => {
    const response = await fetch(
      trash ? "/api/wiki?trash=1" : "/api/wiki?bootstrap=1",
    );
    const data = (await response.json().catch(() => null)) as {
      pages?: WikiPageMetaDto[];
      openPageId?: string;
      error?: string;
    } | null;
    if (!response.ok) {
      throw new Error(data?.error ?? "Failed to load wiki.");
    }
    setPages(data?.pages ?? []);
    return data;
  }, [trashMode]);

  const loadPage = useCallback(async (pageId: string) => {
    const response = await fetch(`/api/wiki/${encodeURIComponent(pageId)}`);
    const data = (await response.json().catch(() => null)) as {
      page?: WikiPageDto;
      error?: string;
    } | null;
    if (!response.ok || !data?.page) {
      throw new Error(data?.error ?? "Page not found.");
    }
    skipNextSave.current = true;
    setPage(data.page);
    setTitle(data.page.title);
    setMarkdown(data.page.markdown);
    versionRef.current = data.page.version;
    return data.page;
  }, []);

  useEffect(() => {
    if (seeded) {
      if (!initialPageId && initialPage?.id) {
        router.replace(`/wiki/${initialPage.id}`);
      } else if (initialPageId && !initialPage) {
        // Seeded tree but missing page body — fetch client-side.
        void loadPage(initialPageId).catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Failed to load page.",
          );
        });
      }
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const data = await refreshTree(false);
        if (cancelled) return;
        const openId = initialPageId ?? data?.openPageId ?? null;
        if (openId) {
          await loadPage(openId);
          if (!initialPageId && openId) {
            router.replace(`/wiki/${openId}`);
          }
        }
        setLoaded(true);
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error ? cause.message : "Failed to load wiki.",
          );
          setLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // Bootstrap once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = useCallback(
    async (nextTitle: string, nextMarkdown: string) => {
      if (!page || trashMode) return;
      if (nextTitle === page.title && nextMarkdown === page.markdown) return;
      setStatus("Saving…");
      setError(null);
      try {
        const response = await fetch(
          `/api/wiki/${encodeURIComponent(page.id)}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: nextTitle,
              markdown: nextMarkdown,
              expectedVersion: versionRef.current,
            }),
          },
        );
        const data = (await response.json().catch(() => null)) as {
          page?: WikiPageDto;
          error?: string;
          conflict?: boolean;
        } | null;
        if (response.status === 409 && data?.page) {
          setError("This page changed in another tab. Reloaded.");
          skipNextSave.current = true;
          setPage(data.page);
          setTitle(data.page.title);
          setMarkdown(data.page.markdown);
          versionRef.current = data.page.version;
          setStatus(null);
          return;
        }
        if (!response.ok || !data?.page) {
          throw new Error(data?.error ?? "Failed to save.");
        }
        setPage(data.page);
        versionRef.current = data.page.version;
        setPages((prev) =>
          prev.map((row) =>
            row.id === data.page!.id
              ? {
                  ...row,
                  title: data.page!.title,
                  version: data.page!.version,
                  updatedAt: data.page!.updatedAt,
                }
              : row,
          ),
        );
        setStatus("Saved");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Failed to save.");
        setStatus(null);
      }
    },
    [page, trashMode],
  );

  useEffect(() => {
    if (!loaded || !page || trashMode) return;
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void persist(title, markdown);
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [loaded, markdown, page, persist, title, trashMode]);

  const selectPage = useCallback(
    async (id: string) => {
      setError(null);
      setStatus(null);
      try {
        await loadPage(id);
        router.push(`/wiki/${id}`);
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Failed to open page.",
        );
      }
    },
    [loadPage, router],
  );

  const createPage = useCallback(
    async (
      parentId: string | null,
      pageKind: "page" | "instruction" = "page",
    ) => {
      setError(null);
      try {
        const response = await fetch("/api/wiki", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            parentId,
            pageKind,
            title:
              pageKind === "instruction" ? "New instruction" : "Untitled",
            markdown: "",
          }),
        });
        const data = (await response.json().catch(() => null)) as {
          page?: WikiPageDto;
          error?: string;
        } | null;
        if (!response.ok || !data?.page) {
          throw new Error(data?.error ?? "Failed to create page.");
        }
        await refreshTree(false);
        await selectPage(data.page.id);
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Failed to create page.",
        );
      }
    },
    [refreshTree, selectPage],
  );

  const deletePage = useCallback(
    async (id: string) => {
      setError(null);
      try {
        const response = await fetch(`/api/wiki/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const data = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        if (!response.ok) {
          throw new Error(data?.error ?? "Failed to delete.");
        }
        const tree = await refreshTree(false);
        const nextId =
          tree?.pages?.find((row) => row.id !== id)?.id ??
          tree?.openPageId ??
          null;
        if (nextId) {
          await selectPage(nextId);
        } else {
          setPage(null);
          router.push("/wiki");
        }
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Failed to delete page.",
        );
      }
    },
    [refreshTree, router, selectPage],
  );

  const restoreFromTrash = useCallback(
    async (id: string) => {
      setError(null);
      try {
        const response = await fetch(
          `/api/wiki/${encodeURIComponent(id)}/trash/restore`,
          { method: "POST" },
        );
        const data = (await response.json().catch(() => null)) as {
          page?: WikiPageDto;
          error?: string;
        } | null;
        if (!response.ok || !data?.page) {
          throw new Error(data?.error ?? "Failed to restore.");
        }
        setTrashMode(false);
        await refreshTree(false);
        await selectPage(data.page.id);
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Failed to restore page.",
        );
      }
    },
    [refreshTree, selectPage],
  );

  const toggleTrash = useCallback(async () => {
    const next = !trashMode;
    setTrashMode(next);
    setError(null);
    try {
      const data = await refreshTree(next);
      if (next) {
        setPage(null);
        setTitle("");
        setMarkdown("");
      } else if (data?.openPageId) {
        await selectPage(data.openPageId);
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Failed to switch view.",
      );
    }
  }, [refreshTree, selectPage, trashMode]);

  if (!loaded) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        Loading wiki…
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-64 shrink-0 flex-col border-r bg-background/50">
        <div className="flex items-center gap-1 border-b px-2 py-2">
          <Button
            className="h-8 flex-1 justify-start px-2 text-sm"
            onClick={() => void toggleTrash()}
            type="button"
            variant={trashMode ? "secondary" : "ghost"}
          >
            <Trash2Icon className="size-3.5" />
            {trashMode ? "Back to wiki" : "Trash"}
          </Button>
          <Button
            className="h-8 px-2"
            onClick={() => {
              window.location.href = "/api/wiki/export";
            }}
            title="Export markdown zip"
            type="button"
            variant="ghost"
          >
            <DownloadIcon className="size-3.5" />
          </Button>
        </div>
        {!trashMode ? (
          <div className="px-2 pt-2">
            <Button
              className="w-full justify-start"
              onClick={() => void createPage(null, "instruction")}
              type="button"
              variant="secondary"
            >
              <SparklesIcon className="size-4" />
              New instruction
            </Button>
          </div>
        ) : null}
        <WikiTree
          activeId={page?.id ?? null}
          onCreateChild={(parentId) => void createPage(parentId)}
          onCreateRoot={() => void createPage(null)}
          onDelete={(id) => void deletePage(id)}
          onRestore={(id) => void restoreFromTrash(id)}
          onSelect={(id) => void selectPage(id)}
          pages={pages}
          trashMode={trashMode}
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-6 pt-14 pb-10">
        <div className="mx-auto flex w-full max-w-3xl flex-col">
          {error ? (
            <p className="mb-3 text-sm text-destructive">{error}</p>
          ) : null}
          {!page ? (
            <p className="text-sm text-muted-foreground">
              {trashMode
                ? "Select a trashed page to restore it."
                : "Select or create a page."}
            </p>
          ) : (
            <>
              <div className="mb-4 flex items-start justify-between gap-3">
                <Input
                  className="h-auto border-0 bg-transparent px-0 text-3xl font-semibold shadow-none focus-visible:ring-0"
                  onChange={(event) => setTitle(event.target.value)}
                  readOnly={trashMode}
                  value={title}
                />
                <div className="flex shrink-0 items-center gap-2 pt-2">
                  {page.pageKind === "instruction" ? (
                    <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
                      Pearl instruction
                    </span>
                  ) : null}
                  <span className="text-xs text-muted-foreground">
                    {status ?? `v${page.version}`}
                  </span>
                  {!trashMode ? (
                    <Button
                      className="h-8 px-2"
                      onClick={() => setHistoryOpen(true)}
                      type="button"
                      variant="ghost"
                    >
                      <HistoryIcon className="size-3.5" />
                      History
                    </Button>
                  ) : null}
                </div>
              </div>
              {!trashMode ? (
                <WikiEditor
                  markdown={markdown}
                  onMarkdownChange={setMarkdown}
                />
              ) : (
                <pre className="whitespace-pre-wrap rounded-md border bg-muted/20 p-4 text-sm">
                  {markdown || "(empty)"}
                </pre>
              )}
              {!trashMode ? (
                <WikiChildLinks
                  onCreateChild={(parentId) => void createPage(parentId)}
                  onSelect={(id) => void selectPage(id)}
                  pages={pages}
                  parentId={page.id}
                />
              ) : null}
            </>
          )}
        </div>
      </div>

      <WikiHistorySheet
        onOpenChange={setHistoryOpen}
        onRestored={() => {
          if (page) void selectPage(page.id);
          void refreshTree(false);
        }}
        open={historyOpen}
        pageId={page?.id ?? null}
      />
    </div>
  );
}
