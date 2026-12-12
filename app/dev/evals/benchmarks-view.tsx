"use client";

import { useCallback, useEffect, useState } from "react";

import type { QuickBenchmarkRun } from "@/lib/dev/eval-types";
import { cn } from "@/lib/utils";

function fmtPct(v: number | null | undefined): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  return `${Math.round(v * 100)}%`;
}

function fmtMs(v: number | null | undefined): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  return `${Math.round(v)}ms`;
}

function fmtUsd(v: number | null | undefined): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  return `$${v.toFixed(3)}`;
}

function fmtDate(iso?: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function BenchmarksView({
  onOpenRun,
}: {
  readonly onOpenRun: (runId: string) => void;
}) {
  const [benchmarks, setBenchmarks] = useState<QuickBenchmarkRun[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/dev/evals?benchmarks=1", {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const data = (await res.json()) as { benchmarks?: QuickBenchmarkRun[] };
      const list = data.benchmarks ?? [];
      setBenchmarks(list);
      setSelectedId((cur) => cur ?? list[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load benchmarks");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selected =
    benchmarks.find((item) => item.id === selectedId) ?? benchmarks[0] ?? null;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="border-border min-h-0 overflow-y-auto border-r">
        <div className="border-border flex items-center justify-between border-b px-3 py-2">
          <span className="text-muted-foreground text-[11px] font-medium tracking-wide">
            Benchmarks {loading ? "…" : `(${benchmarks.length})`}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="text-muted-foreground hover:text-foreground text-[11px] underline"
          >
            Refresh
          </button>
        </div>
        <ul className="pb-4">
          {benchmarks.map((item) => {
            const active = item.id === selected?.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={cn(
                    "hover:bg-muted/70 w-full px-3 py-2 text-left transition-colors",
                    active && "bg-muted",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] leading-tight truncate">
                      {item.id}
                    </span>
                    <span className="bg-muted text-muted-foreground shrink-0 rounded px-1.5 py-0.5 text-[10px]">
                      {item.kind === "quick-model-matrix" ? "Matrix" : "HTTP TTFT"}
                    </span>
                  </div>
                  <div className="text-muted-foreground mt-1 text-[11px]">
                    {fmtDate(item.createdAt)}
                    {item.kind === "quick-model-matrix" && item.models
                      ? ` · ${item.models.length} model(s)`
                      : null}
                    {item.kind === "quick-http-ttft" && item.profile
                      ? ` · ${item.profile}`
                      : null}
                  </div>
                </button>
              </li>
            );
          })}
          {!loading && benchmarks.length === 0 ? (
            <li className="text-muted-foreground px-3 py-6 text-xs">
              No quick-chat benchmarks yet. Run{" "}
              <code className="text-[11px]">pnpm bench:quick:models</code> or{" "}
              <code className="text-[11px]">pnpm bench:quick:ttft -- --save</code>.
            </li>
          ) : null}
        </ul>
      </aside>

      <main className="min-h-0 overflow-y-auto p-4">
        {error ? (
          <div className="bg-red-500/10 text-red-800 dark:text-red-200 mb-4 rounded-md px-3 py-2 text-xs">
            {error}
          </div>
        ) : null}

        {!selected ? (
          <div className="text-muted-foreground py-10 text-xs">
            Select a benchmark run on the left to compare models or HTTP latency.
          </div>
        ) : selected.kind === "quick-model-matrix" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="font-mono text-sm font-semibold">{selected.id}</h2>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  {fmtDate(selected.createdAt)}
                  {selected.suiteFilter ? ` · suite=${selected.suiteFilter}` : ""}
                  {selected.tagFilter ? ` · tag=${selected.tagFilter}` : ""}
                  {selected.judgeModel ? ` · judge=${selected.judgeModel}` : " · judge=off"}
                </p>
              </div>
            </div>

            <div className="border-border overflow-x-auto rounded-lg border">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-muted/50 text-muted-foreground border-border border-b">
                  <tr>
                    <th className="px-3 py-2 font-medium">Model</th>
                    <th className="px-2.5 py-2 font-medium">Pass</th>
                    <th className="px-2.5 py-2 font-medium">Gate</th>
                    <th className="px-2.5 py-2 font-medium">Judge</th>
                    <th className="px-2.5 py-2 font-medium">Esc F1</th>
                    <th className="px-2.5 py-2 font-medium">Tool</th>
                    <th className="px-2.5 py-2 font-medium">Chat Tool</th>
                    <th className="px-2.5 py-2 font-medium">TTFT p50/p90</th>
                    <th className="px-2.5 py-2 font-medium">Total p50</th>
                    <th className="px-2.5 py-2 font-medium">$/1k turns</th>
                    <th className="px-2.5 py-2 font-medium">Err</th>
                    <th className="px-2.5 py-2 font-medium">Transcripts</th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {(selected.models ?? []).map((row) => (
                    <tr key={row.modelKey} className="hover:bg-muted/30">
                      <td className="px-3 py-2">
                        <div className="font-mono font-medium">{row.modelKey}</div>
                        <div className="text-muted-foreground font-mono text-[10px]">
                          {row.modelId}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 font-mono">
                        {row.passed + row.scored}/{row.totalRuns}
                      </td>
                      <td className="px-2.5 py-2 font-mono">{fmtPct(row.gatePassRate)}</td>
                      <td className="px-2.5 py-2 font-mono">{fmtPct(row.judgePassRate)}</td>
                      <td className="px-2.5 py-2 font-mono">{fmtPct(row.escalationF1)}</td>
                      <td className="px-2.5 py-2 font-mono">{fmtPct(row.toolAccuracy)}</td>
                      <td className="px-2.5 py-2 font-mono">
                        {fmtPct(row.falseToolRateOnChat)}
                      </td>
                      <td className="px-2.5 py-2 font-mono">
                        {fmtMs(row.ttftFirstSignalP50Ms)} / {fmtMs(row.ttftFirstSignalP90Ms)}
                      </td>
                      <td className="px-2.5 py-2 font-mono">{fmtMs(row.totalMsP50)}</td>
                      <td className="px-2.5 py-2 font-mono">
                        {fmtUsd(row.costPer1kTurnsUsd)}
                      </td>
                      <td className="px-2.5 py-2 font-mono">{fmtPct(row.errorRate)}</td>
                      <td className="px-2.5 py-2">
                        <button
                          type="button"
                          onClick={() => onOpenRun(row.runId)}
                          className="text-foreground underline text-[11px]"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selected.models &&
            selected.models.some(
              (m) => m.suiteBreakdown && Object.keys(m.suiteBreakdown).length > 0,
            ) ? (() => {
              const suites = [
                ...new Set(
                  selected.models.flatMap((m) =>
                    Object.keys(m.suiteBreakdown ?? {}),
                  ),
                ),
              ].sort();
              return (
                <div className="space-y-2">
                  <h3 className="text-muted-foreground text-xs font-medium">
                    Per-suite pass breakdown
                  </h3>
                  <div className="border-border overflow-x-auto rounded-lg border">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="bg-muted/50 text-muted-foreground border-border border-b">
                        <tr>
                          <th className="px-3 py-2 font-medium">Model</th>
                          {suites.map((suite) => (
                            <th
                              key={suite}
                              className="px-2.5 py-2 font-mono font-medium"
                            >
                              {suite}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-border divide-y">
                        {selected.models.map((row) => (
                          <tr key={row.modelKey} className="hover:bg-muted/30">
                            <td className="px-3 py-2 font-mono font-medium">
                              {row.modelKey}
                            </td>
                            {suites.map((suite) => {
                              const b = row.suiteBreakdown?.[suite];
                              const pct = b && b.total > 0 ? b.passed / b.total : null;
                              return (
                                <td
                                  key={suite}
                                  className={cn(
                                    "px-2.5 py-2 font-mono",
                                    pct === 1
                                      ? "text-emerald-700 dark:text-emerald-300"
                                      : pct !== null && pct < 0.7
                                        ? "text-red-700 dark:text-red-300"
                                        : "",
                                  )}
                                >
                                  {b ? `${b.passed}/${b.total}` : "—"}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })() : null}
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <h2 className="font-mono text-sm font-semibold">{selected.id}</h2>
              <p className="text-muted-foreground mt-0.5 text-xs">
                {fmtDate(selected.createdAt)}
                {selected.profile ? ` · profile=${selected.profile}` : ""}
                {typeof selected.networkBudgetMs === "number"
                  ? ` · +${selected.networkBudgetMs}ms budget`
                  : ""}
              </p>
            </div>

            <div className="border-border overflow-x-auto rounded-lg border">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-muted/50 text-muted-foreground border-border border-b">
                  <tr>
                    <th className="px-3 py-2 font-medium">Model</th>
                    <th className="px-2.5 py-2 font-medium">Arm</th>
                    <th className="px-2.5 py-2 font-medium">Ans / Esc</th>
                    <th className="px-2.5 py-2 font-medium">Signal p50/p90</th>
                    <th className="px-2.5 py-2 font-medium">Text p50</th>
                    <th className="px-2.5 py-2 font-medium">Tool p50</th>
                    <th className="px-2.5 py-2 font-medium">Total p50/p90</th>
                    <th className="px-2.5 py-2 font-medium">TTFB p50</th>
                    <th className="px-2.5 py-2 font-medium">Tool %</th>
                    <th className="px-2.5 py-2 font-medium">Esc %</th>
                    <th className="px-2.5 py-2 font-medium">Gate</th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {(selected.httpArms ?? []).map((row) => (
                    <tr
                      key={`${row.model}:${row.arm}`}
                      className="hover:bg-muted/30"
                    >
                      <td className="px-3 py-2 font-mono">{row.model}</td>
                      <td className="px-2.5 py-2 font-mono">{row.arm}</td>
                      <td className="px-2.5 py-2 font-mono">
                        {row.answered}/{row.n} · {row.escalated}
                      </td>
                      <td className="px-2.5 py-2 font-mono">
                        {fmtMs(row.p50FirstSignalMs)} / {fmtMs(row.p90FirstSignalMs)}
                      </td>
                      <td className="px-2.5 py-2 font-mono">
                        {fmtMs(row.p50TtftTextMs)}
                      </td>
                      <td className="px-2.5 py-2 font-mono">
                        {fmtMs(row.p50TtftToolMs)}
                      </td>
                      <td className="px-2.5 py-2 font-mono">
                        {fmtMs(row.p50TotalMs)} / {fmtMs(row.p90TotalMs)}
                      </td>
                      <td className="px-2.5 py-2 font-mono">
                        {fmtMs(row.p50TtfbMs)}
                      </td>
                      <td className="px-2.5 py-2 font-mono">
                        {fmtPct(row.toolRate)}
                      </td>
                      <td className="px-2.5 py-2 font-mono">
                        {fmtPct(row.escalateRate)}
                      </td>
                      <td className="px-2.5 py-2 font-mono">{row.gate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
