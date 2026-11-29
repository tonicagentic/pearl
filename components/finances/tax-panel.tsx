"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Loader2Icon,
} from "lucide-react";

import {
  fetchTaxSummary,
  type TaxSummaryPayload,
} from "@/components/finances/api";
import {
  buildTaxTimeline,
  daysUntilLabel,
  type TaxTimelineItem,
} from "@/lib/finance/tax-timeline";
import { cn } from "@/lib/utils";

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

function urgencyClass(item: TaxTimelineItem) {
  switch (item.urgency) {
    case "overdue":
      return "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40";
    case "due_soon":
      return "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40";
    case "filed":
      return "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40";
    default:
      return "border-border bg-muted/40";
  }
}

function urgencyTextClass(item: TaxTimelineItem) {
  switch (item.urgency) {
    case "overdue":
      return "text-red-700 dark:text-red-300";
    case "due_soon":
      return "text-amber-700 dark:text-amber-300";
    case "filed":
      return "text-emerald-700 dark:text-emerald-300";
    default:
      return "text-muted-foreground";
  }
}

/** Estimated tax + due-date timeline (old Pearl Finance filings cards). */
export function TaxPanel() {
  const nowYear = new Date().getFullYear();
  const [year, setYear] = useState(nowYear);
  const [tax, setTax] = useState<TaxSummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const payload = await fetchTaxSummary(year);
        if (cancelled) return;
        setTax(payload);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load tax.");
        setTax(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [year]);

  const timeline = useMemo(
    () => (tax ? buildTaxTimeline(tax) : []),
    [tax],
  );
  const nextDisabled = year >= nowYear + 1;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-lg font-semibold">Tax</h1>
          <p className="text-sm text-muted-foreground">
            Due dates and estimates for {year}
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

      {loading && !tax ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
          Loading tax…
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : (
        <>
          <section className="rounded-lg border bg-card px-3 py-4 sm:px-4">
            <div className="mb-3 flex items-center gap-2">
              <CalendarIcon
                className="size-4 text-muted-foreground"
                aria-hidden
              />
              <h2 className="text-sm font-medium text-muted-foreground">
                Due date timeline
              </h2>
            </div>
            {timeline.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No due dates available for this year.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {timeline.map((item) => (
                  <li
                    key={item.id}
                    className={cn(
                      "rounded-lg border px-3 py-2.5",
                      urgencyClass(item),
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{item.title}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Due {item.dueLabel}
                          {item.detail ? ` · ${item.detail}` : null}
                        </p>
                      </div>
                      <p
                        className={cn(
                          "shrink-0 text-xs font-medium",
                          urgencyTextClass(item),
                        )}
                      >
                        {daysUntilLabel(item)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-lg border bg-card px-3 py-4 sm:px-4">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="text-sm font-medium text-muted-foreground">
                Estimated tax
              </h2>
              {tax?.liability ? (
                <p className="text-base font-semibold tabular-nums">
                  {tax.liability.totalLabel}
                </p>
              ) : null}
            </div>

            {!tax?.liability ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-muted-foreground">
                  {tax?.hasParams === false
                    ? `Tax rates for ${year} are not loaded yet.`
                    : "Set up your tax profile to see estimated liability and quarterly payments."}
                </p>
                <Link
                  href="/settings/money/tax"
                  className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
                >
                  Open tax settings
                </Link>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <MoneyRow
                    label="Federal"
                    value={tax.liability.federalLabel}
                  />
                  <MoneyRow label="State" value={tax.liability.stateLabel} />
                  {tax.liability.local > 0.0001 ? (
                    <MoneyRow label="Local" value={tax.liability.localLabel} />
                  ) : null}
                  <MoneyRow
                    label="Total estimated"
                    value={tax.liability.totalLabel}
                    emphasis
                  />
                  <MoneyRow
                    label="Federal safe harbor"
                    value={tax.liability.safeHarborFederalLabel}
                  />
                </div>

                {tax.quarterly ? (
                  <div className="flex flex-col gap-2 border-t pt-3">
                    <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                      Quarterly target
                    </p>
                    <MoneyRow
                      label="Federal / quarter"
                      value={tax.quarterly.federalLabel}
                    />
                    <MoneyRow
                      label="State / quarter"
                      value={tax.quarterly.stateLabel}
                    />
                    <MoneyRow
                      label="Total / quarter"
                      value={tax.quarterly.totalLabel}
                      emphasis
                    />
                  </div>
                ) : null}

                {tax.remaining ? (
                  <div className="flex flex-col gap-2 border-t pt-3">
                    <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                      Remaining
                    </p>
                    <MoneyRow
                      label="Federal"
                      value={tax.remaining.federalLabel}
                    />
                    <MoneyRow label="State" value={tax.remaining.stateLabel} />
                    <MoneyRow
                      label="Total remaining"
                      value={tax.remaining.totalLabel}
                      emphasis
                    />
                  </div>
                ) : null}

                {tax.activities.length > 0 ? (
                  <div className="flex flex-col gap-2 border-t pt-3">
                    <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                      Tax activities
                    </p>
                    {tax.activities.map((a) => (
                      <MoneyRow
                        key={a.id}
                        label={
                          a.entityName
                            ? `${a.label} · ${a.entityName}`
                            : a.label
                        }
                        value={a.profitLabel}
                      />
                    ))}
                  </div>
                ) : null}

                {[...tax.limitations, ...tax.notes].length > 0 ? (
                  <div className="flex flex-col gap-1 border-t pt-3">
                    {[...tax.limitations, ...tax.notes].map((note) => (
                      <p key={note} className="text-xs text-muted-foreground">
                        {note}
                      </p>
                    ))}
                  </div>
                ) : null}

                <Link
                  href="/settings/money/tax"
                  className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Edit tax profile
                </Link>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
