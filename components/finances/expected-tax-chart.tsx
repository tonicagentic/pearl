"use client";

import type { TaxSummaryPayload } from "@/components/finances/api";
import { HorizontalBarList } from "@/components/finances/horizontal-bar-list";
import { VerticalBarChart } from "@/components/finances/vertical-bar-chart";
import { cn } from "@/lib/utils";

const KIND_COLORS: Record<string, string> = {
  w2: "var(--chart-1, #3d6b5a)",
  self_employed: "var(--chart-2, #c47a3a)",
  k1: "var(--chart-3, #4a6fa5)",
  rental: "var(--chart-4, #7a5c8a)",
  investments: "var(--chart-5, #2f6f7e)",
  other: "var(--chart-6, #6b6b6b)",
};

type CurvePoint = NonNullable<TaxSummaryPayload["owedCurve"]>[number];
type KindRow = NonNullable<TaxSummaryPayload["byKind"]>[number];

/** Horizontal bars: expected tax by income type, plus cumulative month build. */
export function ExpectedTaxChart({
  curve,
  byKind,
  className,
}: {
  readonly curve: CurvePoint[];
  readonly byKind: KindRow[];
  readonly className?: string;
}) {
  if (curve.length === 0 || byKind.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Add tax activities (W-2, Schedule C, investments, …) to project expected
        tax owed by income type.
      </p>
    );
  }

  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const monthItems = curve.map((p) => ({
    id: `m-${p.month}`,
    label: p.label,
    value: p.expectedTotal,
    valueLabel: p.expectedTotalLabel,
    color: "var(--chart-2, #c47a3a)",
    muted: p.month > currentMonth,
  }));

  return (
    <div className={cn("flex flex-col gap-5", className)}>
      <div>
        <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          By income type
        </p>
        <HorizontalBarList
          items={byKind.map((row) => ({
            id: row.kind,
            label: row.label,
            value: row.tax,
            valueLabel: row.taxLabel,
            color: KIND_COLORS[row.kind] ?? KIND_COLORS.other,
          }))}
        />
      </div>

      <div>
        <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Cumulative by month
        </p>
        <VerticalBarChart items={monthItems} />
      </div>
    </div>
  );
}
