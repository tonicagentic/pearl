"use client";

import { useEffect, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon } from "lucide-react";

import {
  fetchIncomeStatement,
  fetchIncomeStatementMonth,
  fetchTaxSummary,
  type IncomeStatementPayload,
  type TaxSummaryPayload,
} from "@/components/finances/api";
import { HorizontalBarList } from "@/components/finances/horizontal-bar-list";
import { TaxSummarySections } from "@/components/finances/tax-summary-sections";
import {
  VerticalBarChart,
  type VerticalBarDueUrgency,
} from "@/components/finances/vertical-bar-chart";
import {
  buildTaxTimeline,
  type TaxTimelineUrgency,
} from "@/lib/finance/tax-timeline";

function urgencyRank(u: TaxTimelineUrgency): number {
  switch (u) {
    case "overdue":
      return 0;
    case "due_soon":
      return 1;
    case "upcoming":
      return 2;
    default:
      return 3;
  }
}

function compactMoney(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 10_000) return `$${Math.round(amount / 1000)}k`;
  if (abs >= 1000) {
    const k = amount / 1000;
    return `$${k.toFixed(k >= 10 ? 0 : 1)}k`;
  }
  return `$${Math.round(amount)}`;
}

function amountForDue(
  tax: TaxSummaryPayload,
  item: ReturnType<typeof buildTaxTimeline>[number],
): { amount: number; amountLabel: string } | null {
  if (item.kind === "estimate") {
    if (item.id.startsWith("est-fed-") && !item.title.includes("&")) {
      const amount = tax.quarterly?.federal ?? 0;
      if (amount <= 0) return null;
      return { amount, amountLabel: compactMoney(amount) };
    }
    if (item.id.startsWith("est-state-")) {
      const amount = tax.quarterly?.state ?? 0;
      if (amount <= 0) return null;
      return { amount, amountLabel: compactMoney(amount) };
    }
    const amount = tax.quarterly?.total ?? 0;
    if (amount <= 0) return null;
    return { amount, amountLabel: compactMoney(amount) };
  }
  if (item.kind === "filing") {
    const amount =
      item.id === "file-state"
        ? (tax.remaining?.state ?? 0)
        : (tax.remaining?.federal ?? 0);
    if (amount <= 0 && item.urgency === "filed") {
      return { amount: 0, amountLabel: "Filed" };
    }
    if (amount <= 0) return null;
    return { amount, amountLabel: compactMoney(amount) };
  }
  // Extension: full remaining balance once
  const amount = tax.remaining?.total ?? 0;
  if (amount <= 0) return null;
  return { amount, amountLabel: compactMoney(amount) };
}

/** Map tax due dates onto calendar months for the year chart. */
function dueDotsByMonth(
  tax: TaxSummaryPayload | null,
  year: number,
): Map<
  number,
  {
    urgency: VerticalBarDueUrgency;
    title: string;
    amount: number;
    amountLabel: string;
  }
> {
  const map = new Map<
    number,
    {
      urgency: VerticalBarDueUrgency;
      title: string;
      amount: number;
      amountLabel: string;
    }
  >();
  if (!tax) return map;
  for (const item of buildTaxTimeline(tax)) {
    if (item.dueAt.getFullYear() !== year) continue;
    const month = item.dueAt.getMonth() + 1;
    const money = amountForDue(tax, item);
    const prev = map.get(month);
    if (!prev) {
      map.set(month, {
        urgency: item.urgency,
        title: item.title,
        amount: money?.amount ?? 0,
        amountLabel: money?.amountLabel ?? "",
      });
      continue;
    }
    const nextAmount = prev.amount + (money?.amount ?? 0);
    const worse =
      urgencyRank(item.urgency) < urgencyRank(prev.urgency)
        ? item.urgency
        : prev.urgency;
    map.set(month, {
      urgency: worse,
      title: `${prev.title}; ${item.title}`,
      amount: nextAmount,
      amountLabel:
        nextAmount > 0
          ? compactMoney(nextAmount)
          : money?.amountLabel || prev.amountLabel,
    });
  }
  return map;
}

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

/** Year income by month + tax estimate build for the Finances Income tab. */
export function IncomePanel() {
  const now = new Date();
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth() + 1;
  const [year, setYear] = useState(nowYear);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(
    nowYear === year ? nowMonth : null,
  );
  const [income, setIncome] = useState<IncomeStatementPayload | null>(null);
  const [monthDetail, setMonthDetail] = useState<IncomeStatementPayload | null>(
    null,
  );
  const [tax, setTax] = useState<TaxSummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedMonth(year === nowYear ? nowMonth : 12);
  }, [year, nowYear, nowMonth]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const [incomeResult, taxResult] = await Promise.allSettled([
          fetchIncomeStatement(year),
          fetchTaxSummary(year),
        ]);
        if (cancelled) return;
        if (incomeResult.status === "fulfilled") {
          setIncome(incomeResult.value);
        } else {
          setIncome(null);
        }
        if (taxResult.status === "fulfilled") {
          setTax(taxResult.value);
        } else {
          setTax(null);
        }
        if (
          incomeResult.status === "rejected" &&
          taxResult.status === "rejected"
        ) {
          const err = incomeResult.reason;
          setError(
            err instanceof Error ? err.message : "Failed to load income.",
          );
        } else if (incomeResult.status === "rejected") {
          const err = incomeResult.reason;
          setError(
            err instanceof Error ? err.message : "Failed to load income.",
          );
        } else {
          setError(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [year]);

  useEffect(() => {
    if (selectedMonth == null) {
      setMonthDetail(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const payload = await fetchIncomeStatementMonth(year, selectedMonth);
        if (!cancelled) setMonthDetail(payload);
      } catch {
        if (!cancelled) setMonthDetail(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [year, selectedMonth]);

  const nextDisabled = year >= nowYear + 1;
  const months = income?.months ?? [];
  const maxMonth = year < nowYear ? 12 : year > nowYear ? 0 : nowMonth;
  const dueDots = dueDotsByMonth(tax, year);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-lg font-semibold">Income</h1>
          <p className="text-sm text-muted-foreground">
            Monthly income and tax for {year}
            {income ? ` · ${income.totals.totalIncomeLabel} YTD` : null}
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
        <>
          <section className="rounded-lg border bg-card px-3 py-4 sm:px-4">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="text-sm font-medium text-muted-foreground">
                By month
              </h2>
              <p className="text-xs text-muted-foreground">
                {selectedMonth != null
                  ? (months.find((m) => m.month === selectedMonth)
                      ?.totalIncomeLabel ?? "Tap a month")
                  : "Tap a month"}
              </p>
            </div>
            <VerticalBarChart
              empty="No monthly income yet for this year."
              items={months.map((row) => ({
                id: String(row.month),
                label: row.label,
                value: row.totalIncome,
                valueLabel: row.totalIncomeLabel,
                color: "var(--chart-1, #3d6b5a)",
                muted: row.month > maxMonth,
                disabled: row.month > maxMonth,
                selected: selectedMonth === row.month,
                due: (() => {
                  const marker = dueDots.get(row.month);
                  if (!marker) return undefined;
                  return {
                    urgency: marker.urgency,
                    title: marker.title,
                    amountLabel: marker.amountLabel || undefined,
                  };
                })(),
                onSelect: () =>
                  setSelectedMonth((prev) =>
                    prev === row.month ? null : row.month,
                  ),
              }))}
            />

            {selectedMonth != null && monthDetail ? (
              <div className="mt-4 border-t pt-3">
                <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {months.find((m) => m.month === selectedMonth)?.label ??
                    "Month"}{" "}
                  detail
                </p>
                <HorizontalBarList
                  empty="No income categorized this month."
                  items={monthDetail.income.map((line) => ({
                    id: line.categoryId ?? line.name,
                    label: line.groupName
                      ? `${line.name} · ${line.groupName}`
                      : line.name,
                    value: line.amount,
                    valueLabel: line.amountLabel,
                    color: "var(--chart-5, #2f6f7e)",
                  }))}
                />
              </div>
            ) : null}
          </section>

          <section className="rounded-lg border bg-card px-3 py-4 sm:px-4">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="text-sm font-medium text-muted-foreground">
                Year income
              </h2>
              <p className="text-base font-semibold tabular-nums">
                {income?.totals.totalIncomeLabel ?? "—"}
              </p>
            </div>
            <HorizontalBarList
              empty="No income categorized for this year yet."
              items={(income?.income ?? []).map((line) => ({
                id: line.categoryId ?? line.name,
                label: line.groupName
                  ? `${line.name} · ${line.groupName}`
                  : line.name,
                value: line.amount,
                valueLabel: line.amountLabel,
                color: "var(--chart-1, #3d6b5a)",
              }))}
            />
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

          {tax ? <TaxSummarySections tax={tax} year={year} /> : null}
        </>
      )}
    </div>
  );
}
