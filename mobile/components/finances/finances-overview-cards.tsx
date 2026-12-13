import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { Text } from "@/components/ui/text";
import type {
  FinanceAccount,
  MonthSpendSummary,
} from "@/src/finances-client";
import { financesGroupHref } from "@/src/spend-sankey";

export const SPEND_PALETTE = [
  "#34A853",
  "#68C17F",
  "#98D6A7",
  "#8BB9E8",
  "#3B82F6",
  "#8B5CF6",
  "#F59E0B",
] as const;

function moneyCompact(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: Math.abs(amount) < 100 && amount % 1 !== 0 ? 2 : 0,
  }).format(Math.abs(amount));
  return `${sign}${formatted}`;
}

function moneyWhole(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(Math.abs(amount));
  return `${sign}${formatted}`;
}

function computeNetBalance(accounts: readonly FinanceAccount[]): number | null {
  let hasNumeric = false;
  let assets = 0;
  let liabilities = 0;
  for (const a of accounts) {
    if (typeof a.balance !== "number" || !Number.isFinite(a.balance)) continue;
    hasNumeric = true;
    if (a.type === "credit" || a.type === "loan") {
      liabilities += a.balance;
    } else {
      assets += a.balance;
    }
  }
  return hasNumeric ? assets - liabilities : null;
}

/** 2×2 Finance bento cards (Spending, Bills, Net worth, Paid/Review). */
export function FinancesBentoGrid({
  summary,
  accounts,
  onOpenSpending,
  onOpenAccounts,
  onOpenInbox,
  onOpenPlan,
}: {
  readonly summary: MonthSpendSummary;
  readonly accounts: readonly FinanceAccount[];
  readonly onOpenSpending: () => void;
  readonly onOpenAccounts: () => void;
  readonly onOpenInbox: () => void;
  readonly onOpenPlan: () => void;
}) {
  const sortedGroups = summary.groups
    .filter((g) => g.amount >= 0.0001)
    .slice()
    .sort((a, b) => b.amount - a.amount);
  const totalGroupSpend = sortedGroups.reduce((sum, g) => sum + g.amount, 0);

  const bills = summary.bills ?? [];
  const topBills = bills.slice(0, 2);
  const netBalance = computeNetBalance(accounts);
  const inboxSpent = summary.inboxSpent ?? 0;
  const hasInbox = inboxSpent > 0.0001;

  const billsExpected = summary.billsMonthlyBurn ?? 0;
  const billsPaid = summary.billsMonthPaid ?? 0;
  const paidRatio =
    billsExpected > 0
      ? Math.max(0.04, Math.min(1, billsPaid / billsExpected))
      : sortedGroups.length > 0
        ? 1
        : 0;

  return (
    <View className="gap-3">
      {/* Row 1: Bills + Spending */}
      <View className="flex-row gap-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Subscriptions and bills"
          onPress={onOpenPlan}
          className="border-border/50 bg-card flex-1 justify-between rounded-[24px] border p-4 active:opacity-80"
          style={{ minHeight: 172 }}
        >
          <View className="gap-0.5">
            <Text variant="secondary" tone="muted" className="text-[14px]">
              Bills
            </Text>
            <Text
              variant="title"
              weight="semibold"
              numberOfLines={1}
              adjustsFontSizeToFit
              className="text-[24px] leading-[30px]"
            >
              {summary.billsMonthlyBurnLabel ?? "$0"}
            </Text>
          </View>

          <View className="bg-muted/70 mt-3 gap-1.5 rounded-2xl p-2.5">
            {topBills.length > 0 ? (
              topBills.map((bill, idx) => (
                <View
                  key={bill.id}
                  className="flex-row items-center justify-between gap-1.5"
                >
                  <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                    <View
                      className="size-4 shrink-0 items-center justify-center rounded-full"
                      style={{
                        backgroundColor:
                          idx === 0 ? "#111111" : SPEND_PALETTE[0],
                      }}
                    >
                      <Text
                        variant="caption"
                        weight="semibold"
                        className="text-[9px] leading-[11px] text-white"
                      >
                        {bill.name.slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <Text
                      variant="caption"
                      tone="default"
                      numberOfLines={1}
                      className="flex-1 text-[12px]"
                    >
                      {bill.name}
                    </Text>
                  </View>
                  <Text
                    variant="caption"
                    tone="default"
                    weight="medium"
                    className="text-[12px]"
                  >
                    {bill.monthlyExpectedLabel}
                  </Text>
                </View>
              ))
            ) : (
              <Text
                variant="caption"
                tone="muted"
                numberOfLines={2}
                className="text-[12px] leading-[16px]"
              >
                No recurring bills yet
              </Text>
            )}
          </View>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Monthly spending"
          onPress={onOpenSpending}
          className="border-border/50 bg-card flex-1 justify-between rounded-[24px] border p-4 active:opacity-80"
          style={{ minHeight: 172 }}
        >
          <View className="gap-0.5">
            <Text variant="secondary" tone="muted" className="text-[14px]">
              Spending
            </Text>
            <Text
              variant="title"
              weight="semibold"
              numberOfLines={1}
              adjustsFontSizeToFit
              className="text-[24px] leading-[30px]"
            >
              {summary.totalSpentLabel}
            </Text>
          </View>

          <View className="bg-muted/70 mt-3 gap-2 rounded-2xl p-2.5">
            <View className="h-2.5 flex-row overflow-hidden rounded-full bg-black/5 dark:bg-white/10">
              {sortedGroups.length > 0 && totalGroupSpend > 0 ? (
                sortedGroups.slice(0, 5).map((group, idx) => (
                  <View
                    key={group.groupId ?? group.name}
                    style={{
                      flex: Math.max(group.amount / totalGroupSpend, 0.06),
                      backgroundColor:
                        SPEND_PALETTE[idx % SPEND_PALETTE.length],
                      marginRight: idx < Math.min(sortedGroups.length, 5) - 1 ? 1.5 : 0,
                    }}
                  />
                ))
              ) : (
                <View className="bg-border flex-1" />
              )}
            </View>

            <View className="gap-1">
              {sortedGroups.slice(0, 2).map((group, idx) => (
                <View
                  key={group.groupId ?? group.name}
                  className="flex-row items-center justify-between gap-1.5"
                >
                  <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                    <View
                      className="size-1.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor:
                          SPEND_PALETTE[idx % SPEND_PALETTE.length],
                      }}
                    />
                    <Text
                      variant="caption"
                      tone="default"
                      numberOfLines={1}
                      className="flex-1 text-[12px]"
                    >
                      {group.name}
                    </Text>
                  </View>
                  <Text
                    variant="caption"
                    tone="default"
                    weight="medium"
                    className="text-[12px]"
                  >
                    {moneyWhole(group.amount)}
                  </Text>
                </View>
              ))}
              {sortedGroups.length === 0 ? (
                <Text variant="caption" tone="muted" className="text-[12px]">
                  No spend yet
                </Text>
              ) : null}
            </View>
          </View>
        </Pressable>
      </View>

      {/* Row 2: Net worth / Balances + Bills paid or Needs review */}
      <View className="flex-row gap-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Account balances"
          onPress={onOpenAccounts}
          className="border-border/50 bg-card flex-1 justify-between rounded-[24px] border p-4 active:opacity-80"
          style={{ minHeight: 158 }}
        >
          <View className="gap-0.5">
            <Text variant="secondary" tone="muted" className="text-[14px]">
              Net worth
            </Text>
            <Text
              variant="title"
              weight="semibold"
              numberOfLines={1}
              adjustsFontSizeToFit
              className="text-[24px] leading-[30px]"
            >
              {netBalance !== null ? moneyCompact(netBalance) : `${accounts.length}`}
            </Text>
          </View>

          <View className="bg-muted/70 mt-3 gap-1.5 rounded-2xl p-2.5">
            <SparklineAccent />
            <View className="flex-row items-center justify-between">
              <Text variant="caption" tone="muted" className="text-[11px]">
                {accounts.length}{" "}
                {accounts.length === 1 ? "account" : "accounts"}
              </Text>
              <Text variant="caption" tone="muted" className="text-[11px]">
                Live
              </Text>
            </View>
          </View>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            hasInbox ? "Uncategorized spending" : "Bills paid this month"
          }
          onPress={hasInbox ? onOpenInbox : onOpenPlan}
          className="border-border/50 bg-card flex-1 justify-between rounded-[24px] border p-4 active:opacity-80"
          style={{ minHeight: 158 }}
        >
          <View className="gap-0.5">
            <Text variant="secondary" tone="muted" className="text-[14px]">
              {hasInbox ? "Needs review" : "Bills paid"}
            </Text>
            <Text
              variant="title"
              weight="semibold"
              numberOfLines={1}
              adjustsFontSizeToFit
              className="text-[24px] leading-[30px]"
            >
              {hasInbox
                ? (summary.inboxSpentLabel ?? moneyWhole(inboxSpent))
                : (summary.billsMonthPaidLabel ?? "$0")}
            </Text>
          </View>

          <View className="bg-muted/70 mt-3 gap-2 rounded-2xl p-2.5">
            <GradientGaugeBar
              progress={hasInbox ? 0.35 : paidRatio}
            />
            <View className="flex-row items-center justify-between">
              <Text
                variant="caption"
                tone="muted"
                numberOfLines={1}
                className="text-[11px]"
              >
                {hasInbox ? "Tap to review" : "$0"}
              </Text>
              <Text
                variant="caption"
                tone="muted"
                numberOfLines={1}
                className="text-[11px]"
              >
                {hasInbox
                  ? "Inbox"
                  : billsExpected > 0
                    ? summary.billsMonthlyBurnLabel ?? moneyWhole(billsExpected)
                    : "All clear"}
              </Text>
            </View>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

/** Clean proportion-bar category breakdown card (replaces clipped Sankey). */
export function SpendBreakdownCard({
  summary,
}: {
  readonly summary: MonthSpendSummary;
}) {
  const groups = summary.groups
    .filter((g) => g.amount >= 0.0001)
    .slice()
    .sort((a, b) => b.amount - a.amount);

  if (groups.length === 0) return null;

  const total = groups.reduce((sum, g) => sum + g.amount, 0);
  const maxAmount = groups[0]?.amount ?? 1;

  return (
    <View className="border-border/50 bg-card gap-3 rounded-[24px] border p-4">
      <View className="flex-row items-baseline justify-between gap-2">
        <Text variant="label" weight="semibold" className="text-[16px]">
          Spend by category
        </Text>
        <Text variant="secondary" tone="muted" weight="medium">
          {summary.totalSpentLabel}
        </Text>
      </View>

      <View className="gap-3">
        {groups.map((group, idx) => {
          const pct = total > 0 ? Math.round((group.amount / total) * 100) : 0;
          const widthPct = Math.max(8, Math.round((group.amount / maxAmount) * 100));
          const color = SPEND_PALETTE[idx % SPEND_PALETTE.length];

          return (
            <Pressable
              key={group.groupId ?? `group:${group.name}`}
              accessibilityRole="button"
              accessibilityLabel={`${group.name}, ${moneyWhole(group.amount)}`}
              onPress={() =>
                router.push(
                  financesGroupHref({
                    year: summary.year,
                    month: summary.month,
                    groupId: group.groupId,
                    groupName: group.groupId ? undefined : group.name,
                  }) as never,
                )
              }
              className="gap-1.5 active:opacity-70"
            >
              <View className="flex-row items-center justify-between gap-2">
                <View className="min-w-0 flex-1 flex-row items-center gap-2">
                  <View
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  <Text
                    variant="body"
                    weight="medium"
                    numberOfLines={1}
                    className="flex-1 text-[15px]"
                  >
                    {group.name}
                  </Text>
                </View>
                <View className="flex-row items-baseline gap-2">
                  <Text variant="caption" tone="muted">
                    {pct}%
                  </Text>
                  <Text variant="body" weight="semibold" className="text-[15px]">
                    {moneyWhole(group.amount)}
                  </Text>
                </View>
              </View>
              <View className="bg-muted/80 h-2 overflow-hidden rounded-full">
                <View
                  className="h-full rounded-full"
                  style={{
                    width: `${widthPct}%`,
                    backgroundColor: color,
                  }}
                />
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Calm bento skeleton while cold cache resolves. */
export function FinancesOverviewSkeleton() {
  return (
    <View className="gap-3">
      <View className="flex-row gap-3">
        <View
          className="border-border/40 bg-card flex-1 justify-between rounded-[24px] border p-4"
          style={{ minHeight: 172 }}
        >
          <View className="gap-2">
            <View className="bg-muted h-3.5 w-14 rounded-full" />
            <View className="bg-muted h-7 w-24 rounded-lg" />
          </View>
          <View className="bg-muted/60 h-14 rounded-2xl" />
        </View>
        <View
          className="border-border/40 bg-card flex-1 justify-between rounded-[24px] border p-4"
          style={{ minHeight: 172 }}
        >
          <View className="gap-2">
            <View className="bg-muted h-3.5 w-16 rounded-full" />
            <View className="bg-muted h-7 w-20 rounded-lg" />
          </View>
          <View className="bg-muted/60 h-14 rounded-2xl" />
        </View>
      </View>
      <View className="flex-row gap-3">
        <View
          className="border-border/40 bg-card flex-1 justify-between rounded-[24px] border p-4"
          style={{ minHeight: 158 }}
        >
          <View className="gap-2">
            <View className="bg-muted h-3.5 w-16 rounded-full" />
            <View className="bg-muted h-7 w-28 rounded-lg" />
          </View>
          <View className="bg-muted/60 h-12 rounded-2xl" />
        </View>
        <View
          className="border-border/40 bg-card flex-1 justify-between rounded-[24px] border p-4"
          style={{ minHeight: 158 }}
        >
          <View className="gap-2">
            <View className="bg-muted h-3.5 w-20 rounded-full" />
            <View className="bg-muted h-7 w-16 rounded-lg" />
          </View>
          <View className="bg-muted/60 h-12 rounded-2xl" />
        </View>
      </View>
    </View>
  );
}

/** Green trend sparkline SVG used in both Net worth card and Onboarding preview. */
export function SparklineAccent() {
  return (
    <Svg width="100%" height={28} viewBox="0 0 120 28" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="finSparkGrad" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#34A853" stopOpacity="0.24" />
          <Stop offset="1" stopColor="#34A853" stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Path
        d="M2 18 L18 16 L30 14 L42 22 L54 15 L68 13 L82 14 L96 11 L108 12 L118 6 L118 28 L2 28 Z"
        fill="url(#finSparkGrad)"
      />
      <Path
        d="M2 18 L18 16 L30 14 L42 22 L54 15 L68 13 L82 14 L96 11 L108 12 L118 6"
        fill="none"
        stroke="#34A853"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** Smooth coral-to-emerald gradient gauge bar with marker tick. */
export function GradientGaugeBar({ progress }: { readonly progress: number }) {
  const clamped = Math.max(0.05, Math.min(0.95, progress));
  const markerX = `${Math.round(clamped * 100)}%` as const;

  return (
    <View className="relative h-4 justify-center">
      <View className="h-2 overflow-hidden rounded-full">
        <Svg width="100%" height={8} viewBox="0 0 120 8" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id="finGaugeGrad" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#F28B82" />
              <Stop offset="0.45" stopColor="#F6C86E" />
              <Stop offset="1" stopColor="#34A853" />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={120} height={8} rx={4} fill="url(#finGaugeGrad)" />
        </Svg>
      </View>
      <View
        className="bg-foreground absolute h-3.5 w-[2px] rounded-full"
        style={{ left: markerX, marginLeft: -1 }}
      />
    </View>
  );
}

export const CARD_HAIRLINE = StyleSheet.hairlineWidth;
