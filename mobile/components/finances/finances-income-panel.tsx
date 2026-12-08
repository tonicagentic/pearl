import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  View,
} from "react-native";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react-native";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { FinancesTaxSummarySections } from "@/components/finances/finances-tax-summary-sections";
import { HorizontalBarList } from "@/components/finances/horizontal-bar-list";
import {
  VerticalBarChart,
  type VerticalBarDueUrgency,
} from "@/components/finances/vertical-bar-chart";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import {
  fetchIncomeStatement,
  fetchIncomeStatementMonth,
  fetchTaxSummary,
  type TaxSummaryPayload,
} from "@/src/finances-client";
import {
  buildTaxTimeline,
  type TaxTimelineUrgency,
} from "@/src/tax-timeline";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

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
  const amount = tax.remaining?.total ?? 0;
  if (amount <= 0) return null;
  return { amount, amountLabel: compactMoney(amount) };
}

function dueDotsByMonth(
  tax: TaxSummaryPayload | undefined,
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
  mutedColor,
  foregroundColor,
  emphasis,
}: {
  readonly label: string;
  readonly value: string;
  readonly mutedColor?: string;
  readonly foregroundColor?: string;
  readonly emphasis?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 12,
      }}
    >
      <Text
        variant="secondary"
        style={{
          flex: 1,
          color: emphasis ? foregroundColor : mutedColor,
          fontWeight: emphasis ? "500" : undefined,
        }}
      >
        {label}
      </Text>
      <Text
        variant="body"
        weight={emphasis ? "semibold" : "medium"}
        style={{ color: foregroundColor }}
      >
        {value}
      </Text>
    </View>
  );
}

/** Monthly income + tax estimate build for the Finances Income tab. */
export function FinancesIncomePanel() {
  const now = new Date();
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth() + 1;
  const [year, setYear] = useState(nowYear);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(nowMonth);
  const { offline } = useNetworkStatus();
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;

  useEffect(() => {
    setSelectedMonth(year === nowYear ? nowMonth : 12);
  }, [year, nowYear, nowMonth]);

  const incomeQuery = useQuery({
    queryKey: queryKeys.financesIncome(year),
    queryFn: () => fetchIncomeStatement(year),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const taxQuery = useQuery({
    queryKey: queryKeys.financesTaxSummary(year),
    queryFn: () => fetchTaxSummary(year),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const monthQuery = useQuery({
    queryKey: ["finances", "income-month", year, selectedMonth],
    queryFn: () => fetchIncomeStatementMonth(year, selectedMonth!),
    enabled: selectedMonth != null,
    staleTime: 60_000,
  });

  const income = incomeQuery.data;
  const tax = taxQuery.data;
  const monthDetail = monthQuery.data;
  const loading =
    (incomeQuery.isPending && income === undefined) ||
    (taxQuery.isPending && tax === undefined);
  const showError =
    (showQueryErrorBanner(offline, incomeQuery.error) ||
      showQueryErrorBanner(offline, taxQuery.error)) &&
    !income;
  const nextDisabled = year >= nowYear + 1;
  const months = income?.months ?? [];
  const maxMonth = year < nowYear ? 12 : year > nowYear ? 0 : nowMonth;
  const dueDots = dueDotsByMonth(tax, year);

  return (
    <View style={{ gap: 20 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous year"
          onPress={() => setYear((y) => y - 1)}
          hitSlop={8}
          style={{
            width: 36,
            height: 36,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 8,
            borderWidth: 1,
            borderColor,
          }}
        >
          <Icon as={ChevronLeftIcon} className="size-4 text-foreground" />
        </Pressable>
        <View style={{ alignItems: "center", gap: 2 }}>
          <Text variant="body" weight="semibold">
            {year}
          </Text>
          <Text variant="caption" style={{ color: mutedColor }}>
            Monthly income + tax
            {income ? ` · ${income.totals.totalIncomeLabel}` : null}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next year"
          disabled={nextDisabled}
          onPress={() => {
            if (nextDisabled) return;
            setYear((y) => y + 1);
          }}
          hitSlop={8}
          style={{
            width: 36,
            height: 36,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 8,
            borderWidth: 1,
            borderColor,
            opacity: nextDisabled ? 0.35 : 1,
          }}
        >
          <Icon as={ChevronRightIcon} className="size-4 text-foreground" />
        </Pressable>
      </View>

      {loading ? (
        <View style={{ paddingVertical: 40, alignItems: "center" }}>
          <ActivityIndicator />
        </View>
      ) : showError ? (
        <Pressable
          onPress={() => {
            void incomeQuery.refetch();
            void taxQuery.refetch();
          }}
        >
          <Text variant="secondary" style={{ color: mutedColor }}>
            {queryErrorMessage(
              incomeQuery.error ?? taxQuery.error,
              "Failed to load income.",
            )}
          </Text>
        </Pressable>
      ) : (
        <>
          <View
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 12,
              padding: 14,
              gap: 10,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "baseline",
              }}
            >
              <Text variant="secondary" tone="muted">
                By month
              </Text>
              <Text variant="caption" style={{ color: mutedColor }}>
                {selectedMonth != null
                  ? (months.find((m) => m.month === selectedMonth)
                      ?.totalIncomeLabel ?? "Tap a month")
                  : "Tap a month"}
              </Text>
            </View>
            <VerticalBarChart
              mutedColor={mutedColor}
              foregroundColor={foregroundColor}
              empty="No monthly income yet for this year."
              items={months.map((row) => ({
                id: String(row.month),
                label: row.label,
                value: row.totalIncome,
                valueLabel: row.totalIncomeLabel,
                color: "#3d6b5a",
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
              <View
                style={{
                  gap: 8,
                  borderTopWidth: 1,
                  borderTopColor: borderColor,
                  paddingTop: 12,
                }}
              >
                <Text
                  variant="caption"
                  weight="medium"
                  style={{
                    color: mutedColor,
                    textTransform: "uppercase",
                    letterSpacing: 0.4,
                  }}
                >
                  {months.find((m) => m.month === selectedMonth)?.label ??
                    "Month"}{" "}
                  detail
                </Text>
                <HorizontalBarList
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                  trackColor={borderColor}
                  empty="No income categorized this month."
                  items={monthDetail.income.map((line) => ({
                    id: line.categoryId ?? line.name,
                    label: line.groupName
                      ? `${line.name} · ${line.groupName}`
                      : line.name,
                    value: line.amount,
                    valueLabel: line.amountLabel,
                    color: "#2f6f7e",
                  }))}
                />
              </View>
            ) : null}
          </View>

          <View
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 12,
              padding: 14,
              gap: 12,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <Text variant="secondary" tone="muted">
                Year income
              </Text>
              <Text variant="title" weight="semibold">
                {income?.totals.totalIncomeLabel ?? "—"}
              </Text>
            </View>

            <HorizontalBarList
              mutedColor={mutedColor}
              foregroundColor={foregroundColor}
              trackColor={borderColor}
              empty="No income categorized for this year yet."
              items={(income?.income ?? []).map((line) => ({
                id: line.categoryId ?? line.name,
                label: line.groupName
                  ? `${line.name} · ${line.groupName}`
                  : line.name,
                value: line.amount,
                valueLabel: line.amountLabel,
                color: "#3d6b5a",
              }))}
            />

            {income ? (
              <View
                style={{
                  gap: 8,
                  borderTopWidth: 1,
                  borderTopColor: borderColor,
                  paddingTop: 12,
                }}
              >
                <MoneyRow
                  label="Operating net"
                  value={income.totals.operatingNetLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                />
                <MoneyRow
                  label="Tax payments"
                  value={income.totals.totalTaxesLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                />
                <MoneyRow
                  label="Net after tax"
                  value={income.totals.netAfterTaxLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                  emphasis
                />
              </View>
            ) : null}
          </View>

          {tax ? (
            <FinancesTaxSummarySections
              tax={tax}
              year={year}
              borderColor={borderColor}
              mutedColor={mutedColor}
              foregroundColor={foregroundColor}
            />
          ) : null}
        </>
      )}
    </View>
  );
}
