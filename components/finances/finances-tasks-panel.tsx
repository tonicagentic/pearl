"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2Icon } from "@/components/ui/icons";

type IssueRow = {
  id: string;
  title: string;
  areaName?: string | null;
  state?: string;
};

/** Finances → Tasks tab: life-area issues under Finances. */
export function FinancesTasksPanel() {
  const [issues, setIssues] = useState<IssueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/issues", { cache: "no-store" });
        if (!res.ok) throw new Error("Could not load tasks.");
        const json = (await res.json()) as {
          open?: IssueRow[];
          issues?: IssueRow[];
        };
        if (!cancelled) {
          setIssues(json.open ?? json.issues ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load tasks.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const financesIssues = useMemo(
    () =>
      issues.filter((issue) =>
        (issue.areaName ?? "").toLowerCase().includes("finance"),
      ),
    [issues],
  );

  return (
    <div className="flex flex-col gap-4">
      <header>
        <h1 className="text-lg font-semibold">Tasks</h1>
        <p className="text-sm text-muted-foreground">
          Open loops under the Finances life area.{" "}
          <Link href="/tasks" className="underline underline-offset-2">
            Full tasks inbox
          </Link>
        </p>
      </header>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
          Loading tasks…
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : financesIssues.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No open Finances tasks.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {financesIssues.map((issue) => (
            <li key={issue.id} className="px-3 py-2.5 text-sm">
              <div className="font-medium">{issue.title}</div>
              {issue.areaName ? (
                <div className="text-xs text-muted-foreground">
                  {issue.areaName}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
