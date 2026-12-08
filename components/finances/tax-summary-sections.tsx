"use client";

import Link from "next/link";
import { CalendarIcon } from "lucide-react";

import type { TaxSummaryPayload } from "@/components/finances/api";
import { ExpectedTaxChart } from "@/components/finances/expected-tax-chart";
import { HorizontalBarList } from "@/components/finances/horizontal-bar-list";
import {
  buildTaxTimeline,
  daysUntilLabel,
  type TaxTimelineItem,
} from "@/lib/finance/tax-timeline";
import { cn } from "@/lib/utils";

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

/** Due dates + estimated liability blocks for the Income tab (and Tax if reused). */
export function TaxSummarySections({
  tax,
  year,
}: {
  readonly tax: TaxSummaryPayload;
  readonly year: number;
}) {
  const timeline = buildTaxTimeline(tax);

  return (
    <>
      <section className="rounded-lg border bg-card px-3 py-4 sm:px-4">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-medium text-muted-foreground">
            Expected tax owed
          </h2>
          {tax.liability ? (
            <p className="text-base font-semibold tabular-nums">
              {tax.liability.totalLabel}
            </p>
          ) : null}
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Cumulative estimate by income type (W-2, self-employed, investments,
          …) using loaded {year} rates
          {tax.paramsHint ? ` · ${tax.paramsHint}` : null}.
        </p>
        <ExpectedTaxChart
          curve={tax.owedCurve ?? []}
          byKind={tax.byKind ?? []}
        />
        {tax.byCharacter && tax.byCharacter.length > 0 ? (
          <div className="mt-4 border-t pt-3">
            <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              By tax character
            </p>
            <HorizontalBarList
              items={tax.byCharacter.map((row) => ({
                id: row.character,
                label: `${row.label} · ${row.incomeLabel}`,
                value: row.tax,
                valueLabel: row.taxLabel,
                color: "var(--chart-2, #c47a3a)",
              }))}
            />
          </div>
        ) : null}
      </section>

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
          {tax.liability ? (
            <p className="text-base font-semibold tabular-nums">
              {tax.liability.totalLabel}
            </p>
          ) : null}
        </div>

        {!tax.liability ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">
              {tax.hasParams === false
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
            <HorizontalBarList
              items={[
                {
                  id: "federal",
                  label: "Federal",
                  value: tax.liability.federal,
                  valueLabel: tax.liability.federalLabel,
                  color: "var(--chart-3, #4a6fa5)",
                },
                {
                  id: "state",
                  label: "State",
                  value: tax.liability.state,
                  valueLabel: tax.liability.stateLabel,
                  color: "var(--chart-2, #c47a3a)",
                },
                ...(tax.liability.local > 0.0001
                  ? [
                      {
                        id: "local",
                        label: "Local",
                        value: tax.liability.local,
                        valueLabel: tax.liability.localLabel,
                        color: "var(--chart-4, #7a5c8a)",
                      },
                    ]
                  : []),
                {
                  id: "safe-harbor",
                  label: "Federal safe harbor",
                  value: tax.liability.safeHarborFederal,
                  valueLabel: tax.liability.safeHarborFederalLabel,
                  color: "var(--chart-6, #6b6b6b)",
                  muted: true,
                },
              ]}
            />

            {tax.quarterly ? (
              <div className="border-t pt-3">
                <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Quarterly target
                </p>
                <HorizontalBarList
                  items={[
                    {
                      id: "q-fed",
                      label: "Federal / quarter",
                      value: tax.quarterly.federal,
                      valueLabel: tax.quarterly.federalLabel,
                      color: "var(--chart-3, #4a6fa5)",
                    },
                    {
                      id: "q-state",
                      label: "State / quarter",
                      value: tax.quarterly.state,
                      valueLabel: tax.quarterly.stateLabel,
                      color: "var(--chart-2, #c47a3a)",
                    },
                    {
                      id: "q-total",
                      label: "Total / quarter",
                      value: tax.quarterly.total,
                      valueLabel: tax.quarterly.totalLabel,
                      color: "var(--chart-1, #3d6b5a)",
                    },
                  ]}
                />
              </div>
            ) : null}

            {tax.remaining ? (
              <div className="border-t pt-3">
                <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Remaining
                </p>
                <HorizontalBarList
                  items={[
                    {
                      id: "r-fed",
                      label: "Federal",
                      value: tax.remaining.federal,
                      valueLabel: tax.remaining.federalLabel,
                      color: "var(--chart-3, #4a6fa5)",
                    },
                    {
                      id: "r-state",
                      label: "State",
                      value: tax.remaining.state,
                      valueLabel: tax.remaining.stateLabel,
                      color: "var(--chart-2, #c47a3a)",
                    },
                    {
                      id: "r-total",
                      label: "Total remaining",
                      value: tax.remaining.total,
                      valueLabel: tax.remaining.totalLabel,
                      color: "var(--chart-1, #3d6b5a)",
                    },
                  ]}
                />
              </div>
            ) : null}

            {tax.activities.length > 0 ? (
              <div className="border-t pt-3">
                <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Tax activities
                </p>
                <HorizontalBarList
                  items={tax.activities.map((a) => ({
                    id: a.id,
                    label: a.entityName
                      ? `${a.label} · ${a.entityName}`
                      : a.label,
                    value: a.profit,
                    valueLabel: a.profitLabel,
                    color: "var(--chart-5, #2f6f7e)",
                  }))}
                />
              </div>
            ) : null}

            {[...new Set([...tax.limitations, ...tax.notes])].length > 0 ? (
              <div className="flex flex-col gap-1 border-t pt-3">
                {[...new Set([...tax.limitations, ...tax.notes])].map(
                  (note, i) => (
                    <p
                      key={`${i}:${note}`}
                      className="text-xs text-muted-foreground"
                    >
                      {note}
                    </p>
                  ),
                )}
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
  );
}
