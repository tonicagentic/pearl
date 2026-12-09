"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import type { ProjectNoteDto } from "@/lib/db/project-notes";

const SAVE_DEBOUNCE_MS = 800;

/** Light web note editor for Library deep links. */
export function LibraryNoteEditor({ noteId }: { readonly noteId: string }) {
  const [note, setNote] = useState<ProjectNoteDto | null>(null);
  const [title, setTitle] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/notes/${encodeURIComponent(noteId)}`);
        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(data?.error ?? "Failed to load document.");
        }
        const data = (await response.json()) as { note: ProjectNoteDto };
        if (!cancelled) {
          setNote(data.note);
          setTitle(data.note.title);
          setMarkdown(data.note.markdown);
          setLoaded(true);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Failed to load document.",
          );
          setLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [noteId]);

  const persist = useCallback(
    async (nextTitle: string, nextMarkdown: string) => {
      if (!note) return;
      if (nextTitle === note.title && nextMarkdown === note.markdown) return;
      setStatus("Saving…");
      setError(null);
      try {
        const response = await fetch(
          `/api/notes/${encodeURIComponent(noteId)}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: nextTitle.trim() || "Note",
              markdown: nextMarkdown,
            }),
          },
        );
        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(data?.error ?? "Failed to save.");
        }
        const data = (await response.json()) as { note: ProjectNoteDto };
        setNote(data.note);
        setStatus("Saved");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Failed to save.");
        setStatus(null);
      }
    },
    [note, noteId],
  );

  useEffect(() => {
    if (!loaded || !note) return;
    const timer = setTimeout(() => {
      void persist(title, markdown);
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [loaded, markdown, note, persist, title]);

  if (!loaded) {
    return <p className="text-sm text-muted-foreground">Loading document…</p>;
  }

  if (!note) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-destructive">
          {error ?? "Document not found."}
        </p>
        <Link href="/library?kind=notes" className="text-sm underline">
          Back to Library
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/library?kind=notes"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← Library
        </Link>
        <span className="text-xs text-muted-foreground">
          {error ?? status ?? null}
        </span>
      </div>
      <input
        className="w-full border-0 border-b border-border/60 bg-transparent pb-3 text-2xl font-semibold outline-none"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="New document"
      />
      <textarea
        className="min-h-[60vh] w-full resize-y border-0 bg-transparent px-0 py-1 text-base leading-6 outline-none"
        value={markdown}
        onChange={(event) => setMarkdown(event.target.value)}
        placeholder="Start writing…"
      />
    </div>
  );
}
