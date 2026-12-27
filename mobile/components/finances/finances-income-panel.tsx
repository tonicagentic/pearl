import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { FinancesTaxSummarySections, jurisdictionLabel } from "@/components/finances/finances-tax-summary-sections";
import { HorizontalBarList } from "@/components/finances/horizontal-bar-list";
import { VerticalBarChart, type VerticalBarDueUrgency } from "@/components/finances/vertical-bar-chart";
import { ErrorState } from "@/components/ui/error-state";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import {
  fetchIncomeStatement, fetchIncomeStatementMonth, fetchTaxSummary, type TaxSummaryPayload,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { queryErrorMessage, queryKeys, showQueryErrorBanner } from "@/src/query-client";
import {
  AmountRow, FinanceCard, FinanceDivider, FinanceHeadline, FinanceSection, PeriodStepper, moneyShort, tabular,
} from "./finance-ui";

const INCOME_COLOR = "#22A06B";

type DueMarker = { urgency: VerticalBarDueUrgency; title: string; amount: number };

function dueDotsByMonth(tax: TaxSummaryPayload | undefined, year: number) {
  const map = new Map<number, DueMarker>();
  if (tax?.returnFiledAt) return map;
  for (const item of tax?.planning?.installments ?? []) {
    if (!item.dueDate.startsWith(`${year}-`) || item.remaining <= 0) continue;
    const month = Number(item.dueDate.slice(5, 7));
    const prev = map.get(month);
    map.set(month, {
      urgency: item.status === "overdue" || prev?.urgency === "overdue" ? "overdue" :
        item.status === "due_today" ? "due_soon" : "upcoming",
      title: `${prev ? `${prev.title}; ` : ""}${jurisdictionLabel(item.jurisdiction)} Q${item.quarter}`,
      amount: (prev?.amount ?? 0) + item.remaining,
    });
  }
  return map;
}

/** Taxes tab: the yearly estimate and the income behind it. */
export function FinancesIncomePanel({ year, onYearChange, accountId, entityId }: {
  year: number;
  onYearChange: (year: number) => void;
  accountId?: string;
  entityId?: string;
}) {
  const now = new Date();
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth() + 1;
  const defaultMonth = year === nowYear ? nowMonth : year < nowYear ? 12 : null;
  const [picked, setPicked] = useState<{ year: number; month: number | null } | null>(null);
  const selectedMonth = picked?.year === year ? picked.month : defaultMonth;
  const { offline } = useNetworkStatus();
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedColor = useCSSVariable("--color-muted-foreground") as string | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as string | undefined;

  const incomeQuery = useQuery({
    queryKey: queryKeys.financesIncome(year, accountId, entityId),
    queryFn: () => fetchIncomeStatement(year, accountId, entityId),
    staleTime: 30_000,
  });
  const taxQuery = useQuery({
    queryKey: queryKeys.financesTaxSummary(year),
    queryFn: () => fetchTaxSummary(year),
    staleTime: 30_000,
  });
  const monthQuery = useQuery({
    queryKey: queryKeys.financesIncomeMonth(year, selectedMonth, accountId, entityId),
    queryFn: () => fetchIncomeStatementMonth(year, selectedMonth!, accountId, entityId),
    enabled: selectedMonth != null,
    staleTime: 30_000,
  });

  const income = incomeQuery.data;
  const tax = taxQuery.data;
  const monthDetail = monthQuery.data;
  const months = income?.months ?? [];
  const maxMonth = year < nowYear ? 12 : year > nowYear ? 0 : nowMonth;
  const dueDots = dueDotsByMonth(tax, year);
  const selected = months.find((m) => m.month === selectedMonth);
  const bars = (lines: NonNullable<typeof income>["income"]) => lines.map((line) => ({
    id: line.categoryId ?? line.name, label: line.name, value: line.amount, valueLabel: line.amountLabel, color: INCOME_COLOR,
  }));

  return (
    <View className="gap-6">
      <PeriodStepper label={String(year)} unit="year" previousDisabled={year <= 2018} nextDisabled={year >= nowYear + 1}
        onPrevious={() => onYearChange(year - 1)} onNext={() => onYearChange(year + 1)} />
      {accountId || entityId ? (
        <Text variant="caption" className="px-1">
          Income is filtered to the selected {accountId ? "account" : "entity"}. Tax estimates cover your full return.
        </Text>
      ) : null}

      {taxQuery.isError && !offline ? (
        <RetryBanner message="Couldn’t refresh your tax estimate." onPress={() => void taxQuery.refetch()} />
      ) : null}
      {tax ? <FinancesTaxSummarySections key={year} tax={tax} compact />
        : offline ? <ErrorState variant="offline" compact />
        : taxQuery.isFetching ? <ActivityIndicator /> : null}

      {income ? (
        <FinanceSection title="Income">
          <FinanceCard>
            <FinanceHeadline label={`Earned in ${year}`} value={income.totals.totalIncomeLabel} />
            <HorizontalBarList mutedColor={mutedColor} foregroundColor={foregroundColor} trackColor={borderColor}
              empty="No income recorded this year." items={bars(income.income)} />
            <FinanceDivider inset={0} />
            <AmountRow label="Income minus expenses" value={income.totals.operatingNetLabel} />
            <AmountRow label="Taxes paid from your accounts" value={income.totals.totalTaxesLabel} />
            <AmountRow label="Left after taxes" value={income.totals.netAfterTaxLabel} strong />
          </FinanceCard>
          <FinanceCard>
            <View className="flex-row items-baseline justify-between gap-3">
              <Text variant="detail" weight="semibold">By month</Text>
              <Text variant="secondary" tone={selected ? "default" : "muted"} style={tabular}>
                {selected ? `${selected.label} · ${selected.totalIncomeLabel}` : "Tap a month"}
              </Text>
            </View>
            <VerticalBarChart mutedColor={mutedColor} foregroundColor={foregroundColor}
              empty="No monthly income yet for this year."
              items={months.map((row) => {
                const marker = dueDots.get(row.month);
                return {
                  id: String(row.month), label: row.label, value: row.totalIncome, valueLabel: row.totalIncomeLabel,
                  color: INCOME_COLOR, muted: row.month > maxMonth, disabled: row.month > maxMonth,
                  selected: selectedMonth === row.month,
                  due: marker ? { urgency: marker.urgency, title: marker.title, amountLabel: moneyShort(marker.amount) } : undefined,
                  onSelect: () => setPicked({ year, month: selectedMonth === row.month ? null : row.month }),
                };
              })} />
            {dueDots.size ? <Text variant="caption">Dots mark months with an estimated tax payment due.</Text> : null}
            {selectedMonth != null && monthDetail ? (
              <>
                <FinanceDivider inset={0} />
                <HorizontalBarList mutedColor={mutedColor} foregroundColor={foregroundColor} trackColor={borderColor}
                  empty="No income recorded this month." items={bars(monthDetail.income)} />
              </>
            ) : null}
          </FinanceCard>
        </FinanceSection>
      ) : showQueryErrorBanner(offline, incomeQuery.error) ? (
        <RetryBanner message={queryErrorMessage(incomeQuery.error, "Couldn’t load income.")}
          onPress={() => void incomeQuery.refetch()} />
      ) : offline && tax ? <ErrorState variant="offline" compact /> : incomeQuery.isFetching ? <ActivityIndicator /> : null}
    </View>
  );
}
