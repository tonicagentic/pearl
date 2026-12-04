"use client";

import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { WikiRevisionDto } from "@/lib/db/wiki";

function formatWhen(iso: string) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function simpleDiff(previous: string, next: string): string {
  if (previous === next) return "(unchanged)";
  const prevLines = previous.split("\n");
  const nextLines = next.split("\n");
  const max = Math.max(prevLines.length, nextLines.length);
  const out: string[] = [];
  for (let i = 0; i < max; i += 1) {
    const a = prevLines[i];
    const b = nextLines[i];
    if (a === b) continue;
    if (a !== undefined && b === undefined) out.push(`- ${a}`);
    else if (a === undefined && b !== undefined) out.push(`+ ${b}`);
    else {
      out.push(`- ${a}`);
      out.push(`+ ${b}`);
    }
    if (out.length > 40) {
      out.push("…");
      break;
    }
  }
  return out.length > 0 ? out.join("\n") : "(content changed)";
}

export function WikiHistorySheet({
  open,
  onOpenChange,
  pageId,
  onRestored,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly pageId: string | null;
  readonly onRestored: () => void;
}) {
  const [revisions, setRevisions] = useState<WikiRevisionDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    if (!open || !pageId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const response = await fetch(
          `/api/wiki/${encodeURIComponent(pageId)}/revisions`,
        );
        const data = (await response.json().catch(() => null)) as {
          revisions?: WikiRevisionDto[];
          error?: string;
        } | null;
        if (!response.ok) {
          throw new Error(data?.error ?? "Failed to load history.");
        }
        if (!cancelled) {
          const list = data?.revisions ?? [];
          setRevisions(list);
          setSelectedId(list[0]?.id ?? null);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error ? cause.message : "Failed to load history.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, pageId]);

  const selected = useMemo(
    () => revisions.find((row) => row.id === selectedId) ?? null,
    [revisions, selectedId],
  );

  const previous = useMemo(() => {
    if (!selected) return null;
    const index = revisions.findIndex((row) => row.id === selected.id);
    return index >= 0 && index < revisions.length - 1
      ? revisions[index + 1]!
      : null;
  }, [revisions, selected]);

  const diffText = useMemo(() => {
    if (!selected) return "";
    const prevBody = previous?.markdown ?? "";
    const prevTitle = previous?.title ?? "";
    const titlePart =
      prevTitle === selected.title
        ? ""
        : `Title: ${prevTitle || "(none)"} → ${selected.title}\n\n`;
    return `${titlePart}${simpleDiff(prevBody, selected.markdown)}`;
  }, [previous, selected]);

  async function restore() {
    if (!pageId || !selected) return;
    setRestoring(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/wiki/${encodeURIComponent(pageId)}/restore`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ revisionId: selected.id }),
        },
      );
      const data = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!response.ok) {
        throw new Error(data?.error ?? "Failed to restore.");
      }
      onRestored();
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to restore.");
    } finally {
      setRestoring(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>History</SheetTitle>
          <SheetDescription>
            Saves for this page. Restore writes a new version.
          </SheetDescription>
        </SheetHeader>
        {error ? (
          <p className="px-4 text-sm text-destructive">{error}</p>
        ) : null}
        {loading ? (
          <p className="px-4 text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="grid min-h-0 flex-1 grid-rows-[auto_1fr] gap-3 px-4 pb-4">
            <ul className="max-h-40 overflow-y-auto rounded-md border">
              {revisions.map((rev) => (
                <li key={rev.id}>
                  <button
                    className={`flex w-full flex-col items-start gap-0.5 border-b px-3 py-2 text-left text-sm last:border-b-0 ${
                      selectedId === rev.id ? "bg-muted/60" : "hover:bg-muted/40"
                    }`}
                    onClick={() => setSelectedId(rev.id)}
                    type="button"
                  >
                    <span className="font-medium">
                      v{rev.version} · {formatWhen(rev.createdAt)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {rev.actor === "agent" ? "Agent" : "You"} · {rev.title}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="min-h-0 overflow-y-auto rounded-md border bg-muted/20 p-3">
              <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed">
                {diffText || "Select a revision."}
              </pre>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                disabled={!selected || restoring}
                onClick={() => void restore()}
                type="button"
              >
                {restoring ? "Restoring…" : "Restore this version"}
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
