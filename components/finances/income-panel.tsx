"use client";

import { useEffect, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon } from "lucide-react";

import {
  fetchIncomeStatement,
  type IncomeStatementPayload,
} from "@/components/finances/api";

function MoneyRow({
  label,
  value,
  emphasis,
}: {
  readonly label: string;
  readonly value: string;
  readonly emphasis?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span
        className={
          emphasis
            ? "text-sm font-medium text-foreground"
            : "text-sm text-muted-foreground"
        }
      >
        {label}
      </span>
      <span
        className={
          emphasis
            ? "text-sm font-semibold tabular-nums text-foreground"
            : "text-sm tabular-nums text-foreground"
        }
      >
        {value}
      </span>
    </div>
  );
}

/** Year income statement for the Finances Income tab. */
export function IncomePanel() {
  const nowYear = new Date().getFullYear();
  const [year, setYear] = useState(nowYear);
  const [income, setIncome] = useState<IncomeStatementPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const incomePayload = await fetchIncomeStatement(year);
        if (cancelled) return;
        setIncome(incomePayload);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load income.");
        setIncome(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [year]);

  const nextDisabled = year >= nowYear;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-lg font-semibold">Income</h1>
          <p className="text-sm text-muted-foreground">
            Year to date · {income?.period.label ?? year}
            {income ? ` · ${income.totals.totalIncomeLabel}` : null}
          </p>
        </div>
        <nav className="flex items-center gap-1" aria-label="Year navigation">
          <button
            type="button"
            aria-label="Previous year"
            onClick={() => setYear((y) => y - 1)}
            className="inline-flex size-8 items-center justify-center rounded-md border text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ChevronLeftIcon className="size-4" />
          </button>
          <span className="min-w-[5rem] text-center text-sm font-medium tabular-nums">
            {year}
          </span>
          <button
            type="button"
            aria-label="Next year"
            disabled={nextDisabled}
            onClick={() => {
              if (nextDisabled) return;
              setYear((y) => y + 1);
            }}
            className="inline-flex size-8 items-center justify-center rounded-md border text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <ChevronRightIcon className="size-4" />
          </button>
        </nav>
      </header>

      {loading && !income ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
          Loading income…
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : (
        <section className="rounded-lg border bg-card px-3 py-4 sm:px-4">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-medium text-muted-foreground">
              Income
            </h2>
            <p className="text-base font-semibold tabular-nums">
              {income?.totals.totalIncomeLabel ?? "—"}
            </p>
          </div>
          {income && income.income.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {income.income.map((line) => (
                <li key={line.categoryId ?? line.name}>
                  <MoneyRow
                    label={
                      line.groupName
                        ? `${line.name} · ${line.groupName}`
                        : line.name
                    }
                    value={line.amountLabel}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No income categorized for this year yet.
            </p>
          )}
          {income ? (
            <div className="mt-4 flex flex-col gap-2 border-t pt-3">
              <MoneyRow
                label="Operating net"
                value={income.totals.operatingNetLabel}
              />
              <MoneyRow
                label="Tax payments"
                value={income.totals.totalTaxesLabel}
              />
              <MoneyRow
                label="Net after tax"
                value={income.totals.netAfterTaxLabel}
                emphasis
              />
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
