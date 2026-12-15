import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  View } from "react-native";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { FinancesTaxSummarySections } from "@/components/finances/finances-tax-summary-sections";
import { HorizontalBarList } from "@/components/finances/horizontal-bar-list";
import {
  VerticalBarChart,
  type VerticalBarDueUrgency } from "@/components/finances/vertical-bar-chart";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import {
  fetchIncomeStatement,
  fetchIncomeStatementMonth,
  fetchTaxSummary,
  type TaxSummaryPayload } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner } from "@/src/query-client";

function compactMoney(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 10_000) return `$${Math.round(amount / 1000)}k`;
  if (abs >= 1000) {
    const k = amount / 1000;
    return `$${k.toFixed(k >= 10 ? 0 : 1)}k`;
  }
  return `$${Math.round(amount)}`;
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
  if (tax?.returnFiledAt) return map;
  for (const item of tax?.planning?.installments ?? []) {
    if (!item.dueDate.startsWith(`${year}-`) || item.remaining <= 0) continue;
    const month = Number(item.dueDate.slice(5, 7));
    const prev = map.get(month);
    const nextAmount = (prev?.amount ?? 0) + item.remaining;
    map.set(month, {
      urgency: item.status === "overdue" || prev?.urgency === "overdue" ? "overdue" :
        item.status === "due_today" ? "due_soon" : "upcoming",
      title: `${prev ? `${prev.title}; ` : ""}${item.jurisdiction} Q${item.quarter}`,
      amount: nextAmount,
      amountLabel: compactMoney(nextAmount) });
  }
  return map;
}

function MoneyRow({
  label,
  value,
  mutedColor,
  foregroundColor,
  emphasis }: {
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
        gap: 12 }}
    >
      <Text
        variant="secondary"
        style={{
          flex: 1,
          color: emphasis ? foregroundColor : mutedColor,
          fontWeight: emphasis ? "500" : undefined }}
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
export function FinancesIncomePanel({ initialYear = 0, accountId, entityId }: {
  initialYear?: number;
  accountId?: string;
  entityId?: string;
} = {}) {
  const now = new Date();
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth() + 1;
  const [year, setYear] = useState(Number.isInteger(initialYear) && initialYear >= 2018 &&
    initialYear <= nowYear + 1 ? initialYear : nowYear);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(year === nowYear ? nowMonth : year < nowYear ? 12 : null);
  const { offline } = useNetworkStatus();
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;

  function selectYear(next: number) {
    setYear(next);
    setSelectedMonth(next === nowYear ? nowMonth : next < nowYear ? 12 : null);
  }

  const incomeQuery = useQuery({
    queryKey: queryKeys.financesIncome(year, accountId, entityId),
    queryFn: () => fetchIncomeStatement(year, accountId, entityId),
    staleTime: 60_000 });

  const taxQuery = useQuery({
    queryKey: queryKeys.financesTaxSummary(year),
    queryFn: () => fetchTaxSummary(year),
    staleTime: 60_000 });

  const monthQuery = useQuery({
    queryKey: queryKeys.financesIncomeMonth(year, selectedMonth, accountId, entityId),
    queryFn: () => fetchIncomeStatementMonth(year, selectedMonth!, accountId, entityId),
    enabled: selectedMonth != null,
    staleTime: 60_000 });

  const income = incomeQuery.data;
  const tax = taxQuery.data;
  const monthDetail = monthQuery.data;
  const loading = incomeQuery.isFetching && !income;
  const showError = showQueryErrorBanner(offline, incomeQuery.error) && !income;
  const nextDisabled = year >= nowYear + 1;
  const months = income?.months ?? [];
  const maxMonth = year < nowYear ? 12 : year > nowYear ? 0 : nowMonth;
  const dueDots = dueDotsByMonth(tax, year);

  return (
    <View style={{ gap: 20 }}>
      {accountId || entityId ? (
        <Text variant="caption" tone="muted">
          Income is filtered to the selected {accountId ? "account" : "entity"}. Tax estimates cover the full return.
        </Text>
      ) : null}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between" }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous year"
          disabled={year <= 2018}
          onPress={() => selectYear(year - 1)}
          hitSlop={8}
          style={{
            width: 36,
            height: 36,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 8,
            borderWidth: 1,
            borderColor }}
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
            selectYear(year + 1);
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
            opacity: nextDisabled ? 0.35 : 1 }}
        >
          <Icon as={ChevronRightIcon} className="size-4 text-foreground" />
        </Pressable>
      </View>

      {tax ? (
        <FinancesTaxSummarySections key={year} tax={tax} compact />
      ) : taxQuery.isFetching ? <ActivityIndicator /> : null}
      {taxQuery.isError || (!tax && offline) ? (
        <Pressable disabled={offline} onPress={() => void taxQuery.refetch()}>
          <Text variant="secondary">{offline ? "Reconnect for your tax estimate." : "Couldn’t refresh tax estimate. Tap to retry."}</Text>
        </Pressable>
      ) : null}
      {offline && !income ? <Text variant="secondary">Reconnect to load income.</Text> : loading ? (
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
              gap: 10 }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "baseline" }}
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
                    amountLabel: marker.amountLabel || undefined };
                })(),
                onSelect: () =>
                  setSelectedMonth((prev) =>
                    prev === row.month ? null : row.month,
                  ) }))}
            />

            {selectedMonth != null && monthDetail ? (
              <View
                style={{
                  gap: 8,
                  borderTopWidth: 1,
                  borderTopColor: borderColor,
                  paddingTop: 12 }}
              >
                <Text
                  variant="caption"
                  weight="medium"
                  style={{
                    color: mutedColor,
                    letterSpacing: 0.4 }}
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
                    color: "#2f6f7e" }))}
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
              gap: 12 }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: 12 }}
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
                color: "#3d6b5a" }))}
            />

            {income ? (
              <View
                style={{
                  gap: 8,
                  borderTopWidth: 1,
                  borderTopColor: borderColor,
                  paddingTop: 12 }}
              >
                <MoneyRow
                  label="Operating net"
                  value={income.totals.operatingNetLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                />
                <MoneyRow
                  label="Bank tax payments"
                  value={income.totals.totalTaxesLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                />
                <MoneyRow
                  label="Net cash after payments"
                  value={income.totals.netAfterTaxLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                  emphasis
                />
              </View>
            ) : null}
          </View>

        </>
      )}
    </View>
  );
}
