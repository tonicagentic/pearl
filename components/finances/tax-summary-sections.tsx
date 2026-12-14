"use client";

import Link from "next/link";

import { taxPlanForYear, type TaxSummaryPayload } from "@/components/finances/api";
import { ExpectedTaxChart } from "@/components/finances/expected-tax-chart";
import { HorizontalBarList } from "@/components/finances/horizontal-bar-list";
import { formatReportMoney as usd } from "@/lib/finance/report-policy";

/** Use only the year-specific plan for payments, deadlines and projections. */
export function TaxSummarySections({
  tax,
  year,
}: {
  readonly tax: TaxSummaryPayload;
  readonly year: number;
}) {
  const plan = taxPlanForYear(tax, year);
  const totals = plan?.totals;
  const notes = new Set([
    ...(plan?.missingInputs ?? []),
    ...(plan?.assumptions ?? []),
    ...tax.limitations,
  ]);

  return (
    <section className="flex flex-col gap-4 rounded-lg border bg-card px-3 py-4 sm:px-4">
      <header>
        <h2 className="text-sm font-medium">Tax planning · {year}</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {plan?.asOf ? `As of ${plan.asOf}. ` : null}
          Bank transactions alone do not confirm estimated payments or a tax year.
        </p>
        {tax.returnFiledAt ? (
          <p className="mt-1 text-sm">Return marked filed on {tax.returnFiledAt}. Estimates are for reference only.</p>
        ) : null}
      </header>

      {!plan || !totals ? (
        <p className="text-sm text-muted-foreground">
          {plan?.status === "unsupported"
            ? `This tax situation is not supported for ${year}.`
            : plan?.status === "incomplete"
              ? "More information is needed before Pearl can estimate tax."
              : `No tax projection is available for ${year}.`}
        </p>
      ) : (
        <>
          {plan.status === "partial" ? (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              Partial estimate. Only the jurisdictions and inputs shown are included.
            </p>
          ) : null}
          <dl className="flex flex-col gap-2 text-sm">
            {([
              ["Projected annual liability", totals.liability],
              ["Withholding", totals.withholding],
              ["Recorded estimated payments", totals.paidEstimates],
              ["Other payments", totals.otherPayments],
              ["Monthly set-aside", totals.monthlySetAside],
            ] as const).map(([label, amount]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt>{label}</dt>
                <dd className="tabular-nums">{usd(amount)}</dd>
              </div>
            ))}
          </dl>
          <ul className="space-y-2 border-t pt-3 text-sm">
            {plan.jurisdictions.map((row) => (
              <li key={row.jurisdiction}>
                <span className="font-medium capitalize">{row.jurisdiction}</span>
                {" · "}Projected liability {usd(row.liability)}
                <p className="text-xs text-muted-foreground">
                  {row.refund > 0 ? `Projected refund ${usd(row.refund)}` :
                    `Projected balance after payments ${usd(row.balanceDue)}`}
                  {" · "}Safe harbor remaining {usd(row.safeHarborRemaining)}
                </p>
              </li>
            ))}
          </ul>
          {!tax.returnFiledAt && plan.installments.length ? (
            <div className="border-t pt-3">
              <h3 className="mb-2 text-sm font-medium">Safe harbor installments</h3>
              <ul className="space-y-2 text-sm">
                {plan.installments.map((item) => (
                  <li key={`${item.jurisdiction}:${item.quarter}`}>
                    <span className="capitalize">{item.jurisdiction}</span>
                    {" · "}{item.dueDate} · {item.status.replaceAll("_", " ")}
                    <p className="text-xs text-muted-foreground">
                      Target {usd(item.amount)} · credited {usd(item.credited)} · remaining {usd(item.remaining)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {plan.status === "estimate" && tax.owedCurve?.length && tax.byKind?.length ? (
            <ExpectedTaxChart curve={tax.owedCurve} byKind={tax.byKind} />
          ) : null}
        </>
      )}

      {tax.activities.length ? (
        <div className="border-t pt-3">
          <h3 className="mb-2 text-sm font-medium">Tax activities</h3>
          <HorizontalBarList
            items={tax.activities.map((a) => ({
              id: a.id,
              label: a.entityName ? `${a.label} · ${a.entityName}` : a.label,
              value: a.profit,
              valueLabel: a.profitLabel,
              color: "var(--chart-5, #2f6f7e)",
            }))}
          />
        </div>
      ) : null}
      {[...notes].map((note) => (
        <p key={note} className="text-xs text-muted-foreground">{note}</p>
      ))}
      {plan?.sources.length ? (
        <div className="flex flex-wrap gap-3 text-xs">
          {plan.sources.map((source) => (
            <a key={`${source.jurisdiction}:${source.url}`} className="underline" href={source.url}>
              {source.label}
            </a>
          ))}
        </div>
      ) : null}
      <Link href="/settings/money/tax" className="text-sm font-medium underline">
        Edit tax profile
      </Link>
    </section>
  );
}
