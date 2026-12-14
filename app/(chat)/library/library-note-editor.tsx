"use client";

import { CheckIcon, CopyIcon, DownloadIcon, PrinterIcon } from "@/components/ui/icons";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import type { ProjectNoteDto } from "@/lib/db/project-notes";

const SAVE_DEBOUNCE_MS = 800;

function slugFilename(title: string): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${clean || "pearl-document"}.md`;
}

/** Light web note editor for Library deep links with copy/export/print. */
export function LibraryNoteEditor({ noteId }: { readonly noteId: string }) {
  const [note, setNote] = useState<ProjectNoteDto | null>(null);
  const [title, setTitle] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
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

  const copyMarkdown = useCallback(() => {
    const doc = title.trim() ? `# ${title.trim()}\n\n${markdown}` : markdown;
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(doc).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  }, [markdown, title]);

  const downloadMarkdown = useCallback(() => {
    const doc = title.trim() ? `# ${title.trim()}\n\n${markdown}` : markdown;
    const blob = new Blob([doc], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = slugFilename(title);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }, [markdown, title]);

  const printDocument = useCallback(() => {
    if (typeof window !== "undefined") window.print();
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/library?kind=notes"
          className="text-sm text-muted-foreground hover:text-foreground print:hidden"
        >
          ← Library
        </Link>
        <div className="flex items-center gap-2 print:hidden">
          <span className="text-xs text-muted-foreground">
            {error ?? status ?? null}
          </span>
          <button
            type="button"
            onClick={copyMarkdown}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
            title="Copy Markdown"
          >
            {copied ? (
              <CheckIcon className="size-3.5 text-emerald-500" />
            ) : (
              <CopyIcon className="size-3.5" />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
          <button
            type="button"
            onClick={downloadMarkdown}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
            title="Download .md"
          >
            <DownloadIcon className="size-3.5" />
            <span>.md</span>
          </button>
          <button
            type="button"
            onClick={printDocument}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
            title="Print / Save as PDF"
          >
            <PrinterIcon className="size-3.5" />
            <span>PDF</span>
          </button>
        </div>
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
