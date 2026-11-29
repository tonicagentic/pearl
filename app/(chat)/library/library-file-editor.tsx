"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { isEditableCanvasPath } from "@/lib/design/file-preview";

const SAVE_DEBOUNCE_MS = 800;

/** Light web Library file editor — text/markdown via PUT content API. */
export function LibraryFileEditor({
  pathname,
}: {
  readonly pathname: string;
}) {
  const basename = useMemo(() => {
    const parts = pathname.split("/");
    return parts[parts.length - 1] || pathname;
  }, [pathname]);
  const editable = isEditableCanvasPath(basename);
  const isMarkdown = /\.(md|markdown)$/i.test(basename);

  const [content, setContent] = useState("");
  const [baseline, setBaseline] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!editable) {
        if (!cancelled) {
          setLoaded(true);
          setError("This file type isn’t editable in the browser.");
        }
        return;
      }
      try {
        const response = await fetch(
          `/api/artifacts/content?pathname=${encodeURIComponent(pathname)}`,
        );
        if (!response.ok) {
          throw new Error("Could not load file.");
        }
        const text = await response.text();
        if (!cancelled) {
          setContent(text);
          setBaseline(text);
          setLoaded(true);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error ? cause.message : "Failed to load file.",
          );
          setLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editable, pathname]);

  const persist = useCallback(
    async (next: string) => {
      if (!editable || baseline === null || next === baseline) return;
      setStatus("Saving…");
      setError(null);
      try {
        const response = await fetch("/api/artifacts/content", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ pathname, content: next }),
        });
        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(data?.error ?? "Failed to save.");
        }
        setBaseline(next);
        setStatus("Saved");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Failed to save.");
        setStatus(null);
      }
    },
    [baseline, editable, pathname],
  );

  useEffect(() => {
    if (!loaded || !editable) return;
    const timer = setTimeout(() => {
      void persist(content);
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [content, editable, loaded, persist]);

  if (!loaded) {
    return <p className="text-sm text-muted-foreground">Loading file…</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/library?kind=files"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← Library
        </Link>
        <span className="text-xs text-muted-foreground">
          {error ?? status ?? null}
        </span>
      </div>
      <h1 className="truncate text-lg font-semibold">{basename}</h1>
      {editable ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <textarea
            className="min-h-[60vh] w-full resize-y rounded-lg border bg-background px-3 py-3 font-mono text-sm leading-6 outline-none"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder="File contents…"
          />
          {isMarkdown ? (
            <pre className="min-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/30 px-3 py-3 text-sm leading-6">
              {content || "Preview"}
            </pre>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{error}</p>
          <a
            className="self-start rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
            href={`/api/artifacts/content?pathname=${encodeURIComponent(pathname)}&download=1`}
          >
            Download
          </a>
        </div>
      )}
    </div>
  );
}
