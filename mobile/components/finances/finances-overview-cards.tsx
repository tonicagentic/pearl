import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { useFinancePush } from "@/components/finances/finance-navigation";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  InboxIcon,
  RefreshCwIcon,
} from "@/components/ui/icons";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import type {
  FinanceAccount,
  FinancesTransaction,
  MonthSpendSummary,
  PlaidFeedsFreshness,
} from "@/src/finances-client";
import { financesGroupHref } from "@/src/spend-sankey";
import { formatReportMoney, sumMoney } from "@/lib/finance/report-policy";
import { TransactionDetailSheet } from "./transaction-detail-sheet";

export const SPEND_PALETTE = [
  "#34A853",
  "#68C17F",
  "#98D6A7",
  "#8BB9E8",
  "#3B82F6",
  "#8B5CF6",
  "#F59E0B",
] as const;

export function moneyCompact(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: Math.abs(amount) < 100 && amount % 1 !== 0 ? 2 : 0,
  }).format(Math.abs(amount));
  return `${sign}${formatted}`;
}

export function moneyWhole(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(Math.abs(amount));
  return `${sign}${formatted}`;
}

export function computeNetBalance(
  accounts: readonly FinanceAccount[],
): number | null {
  const balances: number[] = [];
  for (const a of accounts) {
    if ("isActive" in a && a.isActive === false) continue;
    if ("currency" in a && a.currency !== "USD") continue;
    if (typeof a.balance !== "number" || !Number.isFinite(a.balance)) return null;
    balances.push(a.type === "credit" || a.type === "loan" ? -a.balance : a.balance);
  }
  return balances.length ? sumMoney(balances) : null;
}

function shortDateLabel(iso: string): string {
  const datePart = iso.slice(0, 10);
  const [y, m, d] = datePart.split("-").map(Number);
  if (!y || !m || !d) return datePart;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function formatRelativeSync(iso: string | null | undefined): string {
  if (!iso) return "Banks linked";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "Banks linked";
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return "Synced just now";
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Synced ${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `Synced ${diffDays}d ago`;
}

/** Quiet Rocket Money–style sync freshness strip with direct Settings/Money bridge. */
export function FinancesSyncBar({
  freshness,
  status,
  syncing,
  onSyncNow,
  onManageBanks,
}: {
  readonly freshness: PlaidFeedsFreshness | null;
  readonly status?: string;
  readonly syncing: boolean;
  readonly onSyncNow: () => void;
  readonly onManageBanks: () => void;
}) {
  const needsAttention = (freshness?.needsReconnectCount ?? 0) > 0 ||
    Boolean(status && !status.startsWith("Checked "));
  const stale = (freshness?.staleItemCount ?? 0) > 0;
  const dotClass = needsAttention
    ? "bg-amber-500"
    : stale
      ? "bg-amber-400"
      : "bg-emerald-500";
  const statusLabel = syncing
    ? "Syncing banks…"
    : status ?? (needsAttention
      ? `${freshness?.needsReconnectCount} ${freshness?.needsReconnectCount === 1 ? "bank needs" : "banks need"} login`
      : formatRelativeSync(freshness?.asOf));

  return (
    <View className="flex-row items-center justify-between gap-2 px-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sync banks now"
        disabled={syncing}
        onPress={onSyncNow}
        className="min-h-11 min-w-0 flex-1 flex-row items-center gap-2 active:opacity-70"
      >
        <View className={`size-2 shrink-0 rounded-full ${dotClass}`} />
        <Text
          variant="caption"
          tone="muted"
          weight="medium"
          numberOfLines={1}
          className="shrink"
        >
          {statusLabel}
        </Text>
        {syncing ? (
          <ActivityIndicator size="small" />
        ) : (
          <View className="flex-row items-center gap-1 rounded-full bg-muted px-2 py-0.5">
            <Icon
              as={RefreshCwIcon}
              size={11}
              className="text-muted-foreground"
            />
            <Text variant="caption" tone="default" weight="medium">
              Sync
            </Text>
          </View>
        )}
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Connected banks"
        onPress={onManageBanks}
        className="shrink-0 flex-row items-center gap-0.5 active:opacity-70"
      >
        <Text variant="caption" weight="medium" tone="default">
          Banks
        </Text>
        <Icon
          as={ChevronRightIcon}
          size={14}
          className="text-muted-foreground"
        />
      </Pressable>
    </View>
  );
}

/** 2×2 Finance bento jump-off cards (Bills, Spending, Net worth, Paid/Review). */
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
  const topBills = bills.filter((b) => b.monthlyExpected > 0).slice(0, 2);
  const netBalance = computeNetBalance(accounts);
  const inboxSpent = summary.inboxSpent ?? 0;
  const hasInbox = inboxSpent !== 0;

  const billsExpected = summary.billsMonthlyBurn ?? 0;
  const billsPaid = summary.billsMonthPaid ?? 0;
  const paidRatio =
    billsExpected > 0
      ? Math.max(0, Math.min(1, billsPaid / billsExpected))
      : 0;

  const today = new Date();
  const isCurrentMonth =
    today.getFullYear() === summary.year &&
    today.getMonth() + 1 === summary.month;
  const daysInMonth = new Date(summary.year, summary.month, 0).getDate();
  const monthProgressPct = isCurrentMonth
    ? Math.max(4, Math.min(100, Math.round((today.getDate() / daysInMonth) * 100)))
    : 100;
  const paceLabel = isCurrentMonth
    ? `Day ${today.getDate()} of ${daysInMonth} · ${monthProgressPct}%`
    : summary.label;

  return (
    <View className="gap-3">
      {/* Row 1: Bills + Spending */}
      <View className="flex-row gap-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Bills and cash plan"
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
              {summary.billsMonthlyBurnLabel ?? "—"}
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
                {summary.bills ? "No recurring bills yet" : "Bills unavailable"}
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
            <View className="flex-row items-center justify-between gap-1">
              <Text variant="secondary" tone="muted" className="text-[14px]">
                Spending
              </Text>
              <Text
                variant="caption"
                tone="muted"
                numberOfLines={1}
                className="text-[11px] tabular-nums"
              >
                {paceLabel}
              </Text>
            </View>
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
            <View className="relative h-2.5 flex-row overflow-hidden rounded-full bg-black/5 dark:bg-white/10">
              {sortedGroups.length > 0 && totalGroupSpend > 0 ? (
                sortedGroups.slice(0, 5).map((group, idx) => (
                  <View
                    key={group.groupId ?? group.name}
                    style={{
                      flex: Math.max(group.amount / totalGroupSpend, 0.06),
                      backgroundColor:
                        SPEND_PALETTE[idx % SPEND_PALETTE.length],
                      marginRight:
                        idx < Math.min(sortedGroups.length, 5) - 1 ? 1.5 : 0,
                    }}
                  />
                ))
              ) : (
                <View className="bg-border flex-1" />
              )}
              {isCurrentMonth ? (
                <View
                  pointerEvents="none"
                  className="bg-foreground/75 absolute top-0 bottom-0 w-[1.5px]"
                  style={{ left: `${monthProgressPct}%` }}
                />
              ) : null}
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
                    {formatReportMoney(group.amount)}
                  </Text>
                </View>
              ))}
              {sortedGroups.length === 0 ? (
                <Text variant="caption" tone="muted" className="text-[12px]">
                  {summary.totalSpent < 0 ? "Net refund" : "No net spend yet"}
                </Text>
              ) : null}
            </View>
          </View>
        </Pressable>
      </View>

      {/* Row 2: Net worth / Accounts + Bills paid or Needs review */}
      <View className="flex-row gap-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Net account balance in USD"
          onPress={onOpenAccounts}
          className="border-border/50 bg-card flex-1 justify-between rounded-[24px] border p-4 active:opacity-80"
          style={{ minHeight: 158 }}
        >
          <View className="gap-0.5">
            <Text variant="secondary" tone="muted" className="text-[14px]">
              Net accounts · USD
            </Text>
            <Text
              variant="title"
              weight="semibold"
              numberOfLines={1}
              adjustsFontSizeToFit
              className={
                netBalance !== null && netBalance < 0
                  ? "text-[24px] leading-[30px] text-rose-600 dark:text-rose-400"
                  : "text-[24px] leading-[30px]"
              }
            >
              {netBalance !== null ? formatReportMoney(netBalance) : "—"}
            </Text>
          </View>

          <View className="mt-3 flex-row items-center justify-between gap-1">
            <Text variant="caption" tone="muted" className="shrink tabular-nums">
              {accounts.length} {accounts.length === 1 ? "account" : "accounts"}
            </Text>
            <Icon as={ChevronRightIcon} className="size-4 text-muted-foreground" />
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
                : (summary.billsMonthPaidLabel ?? "—")}
            </Text>
          </View>

          <View className="bg-muted/70 mt-3 gap-2 rounded-2xl p-2.5">
            {!hasInbox && billsExpected > 0 ? <GradientGaugeBar progress={paidRatio} /> : null}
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
                    ? (summary.billsMonthlyBurnLabel ??
                      moneyWhole(billsExpected))
                    : "No monthly plan"}
              </Text>
            </View>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

/** Conditional contextual card for reconnects, uncategorized inbox, and reconcile. */
export function NeedsAttentionCard({
  needsReconnectCount,
  inboxSpentLabel,
  inboxSpent,
  reconcileAccountCount,
  onOpenBanks,
  onOpenInbox,
  onOpenReconcile,
}: {
  readonly needsReconnectCount: number;
  readonly inboxSpent: number;
  readonly inboxSpentLabel?: string;
  readonly reconcileAccountCount: number;
  readonly onOpenBanks: () => void;
  readonly onOpenInbox: () => void;
  readonly onOpenReconcile: () => void;
}) {
  const rows: {
    key: string;
    label: string;
    detail: string;
    icon: typeof AlertCircleIcon;
    toneClass: string;
    onPress: () => void;
  }[] = [];

  if (needsReconnectCount > 0) {
    rows.push({
      key: "reconnect",
      label: "Reconnect bank",
      detail: `${needsReconnectCount} ${needsReconnectCount === 1 ? "connection needs" : "connections need"} login`,
      icon: AlertCircleIcon,
      toneClass: "text-amber-600 dark:text-amber-400",
      onPress: onOpenBanks,
    });
  }
  if (inboxSpent !== 0) {
    rows.push({
      key: "inbox",
      label: "Categorize inbox",
      detail: `${inboxSpentLabel ?? moneyWhole(inboxSpent)} needs a category`,
      icon: InboxIcon,
      toneClass: "text-blue-600 dark:text-blue-400",
      onPress: onOpenInbox,
    });
  }
  if (reconcileAccountCount > 0) {
    rows.push({
      key: "reconcile",
      label: "Review transactions",
      detail: `${reconcileAccountCount} ${reconcileAccountCount === 1 ? "account has" : "accounts have"} items to review`,
      icon: CheckCircle2Icon,
      toneClass: "text-emerald-600 dark:text-emerald-400",
      onPress: onOpenReconcile,
    });
  }

  if (rows.length === 0) return null;

  return (
    <View className="gap-2">
      <Text variant="secondary" weight="semibold" tone="muted" className="px-1">
        Needs attention
      </Text>
      <View className="border-border/50 bg-card overflow-hidden rounded-[20px] border">
        {rows.map((row, idx) => (
          <View key={row.key}>
            {idx > 0 ? (
              <View
                className="bg-border/60 mx-4"
                style={{ height: StyleSheet.hairlineWidth }}
              />
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={row.label}
              onPress={row.onPress}
              className="flex-row items-center justify-between gap-3 px-4 py-3.5 active:bg-muted/50"
            >
              <View className="min-w-0 flex-1 flex-row items-center gap-3">
                <Icon as={row.icon} className={`size-4.5 shrink-0 ${row.toneClass}`} />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text
                    variant="body"
                    weight="medium"
                    numberOfLines={1}
                    className="text-[15px] leading-[20px]"
                  >
                    {row.label}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {row.detail}
                  </Text>
                </View>
              </View>
              <Icon
                as={ChevronRightIcon}
                className="text-muted-foreground/60 size-4 shrink-0"
              />
            </Pressable>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Recent transactions preview card on Overview with See all → Transactions. */
export function RecentTransactionsCard({
  transactions,
  loading,
  onSeeAll,
  onRefresh,
  detailStaleReason,
}: {
  readonly transactions: readonly FinancesTransaction[];
  readonly loading?: boolean;
  readonly onSeeAll: () => void;
  readonly onRefresh: () => void;
  readonly detailStaleReason?: string;
}) {
  const [detail, setDetail] = useState<FinancesTransaction | null>(null);
  return (
    <View className="gap-2">
      <View className="flex-row items-baseline justify-between px-1">
        <Text variant="secondary" weight="semibold" tone="muted">
          Recent transactions
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="See all transactions"
          onPress={onSeeAll}
          className="min-h-11 justify-center active:opacity-70"
        >
          <Text variant="secondary" weight="medium" tone="default">
            See all
          </Text>
        </Pressable>
      </View>

      <View className="border-border/50 bg-card overflow-hidden rounded-[20px] border">
        {loading && transactions.length === 0 ? (
          <View className="gap-3 p-4">
            {[0, 1, 2].map((i) => (
              <View key={i} className="flex-row items-center justify-between gap-3">
                <View className="flex-1 gap-1.5">
                  <View className="bg-muted h-3.5 w-36 rounded-full" />
                  <View className="bg-muted/70 h-3 w-24 rounded-full" />
                </View>
                <View className="bg-muted h-3.5 w-14 rounded-full" />
              </View>
            ))}
          </View>
        ) : transactions.length === 0 ? (
          <Pressable
            onPress={onSeeAll}
            className="px-4 py-5 active:bg-muted/50"
          >
            <Text variant="secondary" tone="muted">
              No recent transactions yet.
            </Text>
          </Pressable>
        ) : (
          transactions.map((txn, idx) => {
            const title =
              txn.merchant?.name?.trim() ||
              txn.memo?.trim() ||
              txn.category?.name ||
              "Transaction";
            const subParts = [
              shortDateLabel(txn.date),
              txn.category?.name ?? (txn.status === "inbox" ? "Inbox" : null),
              txn.account?.name ?? null,
            ].filter(Boolean);
            const isCredit = txn.amount > 0;
            const amountText =
              txn.amountLabel ??
              `${isCredit ? "+" : ""}${moneyCompact(txn.amount)}`;

            return (
              <View key={txn.id}>
                {idx > 0 ? (
                  <View
                    className="bg-border/60 mx-4"
                    style={{ height: StyleSheet.hairlineWidth }}
                  />
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${title}, ${amountText}`}
                  onPress={() => setDetail(txn)}
                  className="flex-row items-center justify-between gap-3 px-4 py-3 active:bg-muted/50"
                >
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text
                      variant="body"
                      weight="medium"
                      numberOfLines={1}
                      className="text-[15px] leading-[20px]"
                    >
                      {title}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {subParts.join(" · ")}
                    </Text>
                  </View>
                  <Text
                    variant="body"
                    weight="semibold"
                    className={`shrink-0 text-right text-[15px] tabular-nums ${
                      isCredit
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-foreground"
                    }`}
                  >
                    {amountText}
                  </Text>
                </Pressable>
              </View>
            );
          })
        )}
      </View>
      {detail && <TransactionDetailSheet key={detail.id} transaction={detail}
        onClose={() => setDetail(null)} onRefresh={onRefresh} staleReason={detailStaleReason} />}
    </View>
  );
}

/** Clean proportion-bar category breakdown card (used in Spending detail). */
export function SpendBreakdownCard({
  summary,
  accountId,
  entityId,
}: {
  readonly summary: MonthSpendSummary;
  readonly accountId?: string;
  readonly entityId?: string;
}) {
  const openFinance = useFinancePush();
  const groups = summary.groups
    .slice()
    .sort((a, b) => b.amount - a.amount);

  if (groups.length === 0) return null;

  const total = summary.totalSpent;
  const showShares = total > 0 && groups.every(group => group.amount >= 0);
  const maxAmount = Math.max(0.01, ...groups.map((group) => Math.abs(group.amount)));

  return (
    <View className="border-border/50 bg-card gap-3 rounded-[24px] border p-4">
      <View className="flex-row items-baseline justify-between gap-2">
        <Text variant="label" weight="semibold" className="text-[16px]">
          Spend by category
        </Text>
        <Text variant="secondary" tone="muted" weight="medium" className="tabular-nums">
          {summary.totalSpentLabel}
        </Text>
      </View>

      <View className="gap-3">
        {groups.map((group, idx) => {
          const pct = showShares ? `${Math.round((group.amount / total) * 100)}%` : "";
          const widthPct = Math.round((Math.abs(group.amount) / maxAmount) * 100);
          const color = SPEND_PALETTE[idx % SPEND_PALETTE.length];

          return (
            <Pressable
              key={group.groupId ?? `group:${group.name}`}
              accessibilityRole="button"
              accessibilityLabel={`${group.name}, ${formatReportMoney(group.amount)}`}
              onPress={() =>
                openFinance(
                  financesGroupHref({
                    year: summary.year,
                    month: summary.month,
                    groupId: group.groupId,
                    groupName: group.groupId ? undefined : group.name,
                  }), accountId, entityId,
                )
              }
              className="min-h-11 justify-center gap-1.5 active:opacity-70"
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
                    {group.amount < 0 ? "Refund" : pct}
                  </Text>
                  <Text
                    variant="body"
                    weight="semibold"
                    className="min-w-16 text-right text-[15px] tabular-nums"
                  >
                    {formatReportMoney(group.amount)}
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

/** Illustrative trend for the labeled onboarding sample only. */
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
