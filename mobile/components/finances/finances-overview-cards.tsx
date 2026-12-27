import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import {
  AlertCircleIcon,
  ChevronRightIcon,
  LandmarkIcon,
  ListChecksIcon,
  ReceiptIcon,
  type LucideIcon,
} from "@/components/ui/icons";
import { Text } from "@/components/ui/text";
import { sumMoney } from "@/lib/finance/report-policy";
import type {
  FinanceAccount,
  FinancesTransaction,
  MonthSpendSummary,
  PlaidFeedsFreshness,
} from "@/src/finances-client";
import {
  FinanceCard,
  FinanceDivider,
  FinanceEmpty,
  FinanceIcon,
  FinanceRow,
  FinanceSection,
  ProgressBar,
  money,
  tabular,
} from "./finance-ui";
import { TransactionDetailSheet } from "./transaction-detail-sheet";
import { TransactionRow } from "./transaction-row";

export const SPEND_PALETTE = [
  "#3B82F6",
  "#22A06B",
  "#F59E0B",
  "#8B5CF6",
  "#EC6A8A",
  "#14B8A6",
  "#94A3B8",
] as const;

export function computeNetBalance(accounts: readonly FinanceAccount[]): number | null {
  const balances: number[] = [];
  for (const a of accounts) {
    if ("isActive" in a && a.isActive === false) continue;
    if ("currency" in a && a.currency !== "USD") continue;
    if (typeof a.balance !== "number" || !Number.isFinite(a.balance)) return null;
    balances.push(a.type === "credit" || a.type === "loan" ? -a.balance : a.balance);
  }
  return balances.length ? sumMoney(balances) : null;
}

/** Quiet bank status line. Pull to refresh syncs; tapping opens Connected banks. */
export function FinancesSyncBar({ freshness, status, syncing, onManageBanks }: {
  readonly freshness: PlaidFeedsFreshness | null;
  readonly status: string;
  readonly syncing: boolean;
  readonly onManageBanks: () => void;
}) {
  const healthy = status.startsWith("Checked ") && !(freshness?.needsReconnectCount ?? 0);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${status}. Manage connected banks`}
      onPress={onManageBanks} hitSlop={8}
      className="flex-row items-center gap-2 self-start px-1 active:opacity-60">
      {syncing ? <ActivityIndicator size="small" /> : (
        <View className={`size-1.5 rounded-full ${healthy ? "bg-success" : "bg-warning"}`} />
      )}
      <Text variant="caption" numberOfLines={1}>{syncing ? "Updating banks…" : status}</Text>
    </Pressable>
  );
}

function Tile({ label, value, detail, onPress, children }: {
  label: string; value: string; detail: string; onPress: () => void; children?: ReactNode;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value}, ${detail}`}
      onPress={onPress} className="flex-1 active:opacity-70">
      <FinanceCard className="flex-1 justify-between gap-2">
        <View className="gap-1">
          <Text variant="secondary" weight="medium">{label}</Text>
          <Text variant="title" style={tabular} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {value}
          </Text>
        </View>
        <View className="gap-2">
          {children}
          <Text variant="caption" numberOfLines={1}>{detail}</Text>
        </View>
      </FinanceCard>
    </Pressable>
  );
}

export function FinancesBentoGrid({ summary, accounts, onOpenSpending, onOpenAccounts, onOpenInbox, onOpenPlan }: {
  readonly summary: MonthSpendSummary;
  readonly accounts: readonly FinanceAccount[];
  readonly onOpenSpending: () => void;
  readonly onOpenAccounts: () => void;
  readonly onOpenInbox: () => void;
  readonly onOpenPlan: () => void;
}) {
  const groups = summary.groups.filter((g) => g.amount > 0).sort((a, b) => b.amount - a.amount);
  const top = groups.slice(0, 3);
  const rest = sumMoney(groups.slice(3).map((g) => g.amount));
  const segments = [...top.map((g) => ({ name: g.name, amount: g.amount })),
    ...(rest > 0 ? [{ name: "Everything else", amount: rest }] : [])];
  const inbox = summary.inboxSpent ?? 0;
  const bills = summary.bills ?? [];
  const expected = summary.billsMonthlyBurn ?? 0;
  const paid = summary.billsMonthPaid ?? 0;
  const net = computeNetBalance(accounts);
  const monthName = new Date(summary.year, summary.month - 1, 1).toLocaleDateString("en-US", { month: "long" });
  const today = new Date();
  const daysLeft = new Date(summary.year, summary.month, 0).getDate() - today.getDate();

  return (
    <View className="gap-3">
      <FinanceCard flush>
        <Pressable accessibilityRole="button" accessibilityLabel={`Spending in ${monthName}, ${money(summary.totalSpent)}`}
          onPress={onOpenSpending} className="gap-4 p-4 active:bg-muted/40">
          <View className="flex-row items-start justify-between gap-3">
            <View className="min-w-0 flex-1 gap-1">
              <Text variant="secondary" weight="medium">Spent in {monthName}</Text>
              <Text variant="display" style={tabular} numberOfLines={1} adjustsFontSizeToFit>
                {money(summary.totalSpent)}
              </Text>
              <Text variant="caption">
                {daysLeft > 0 ? `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left this month` : "Last day of the month"}
              </Text>
            </View>
            <Icon as={ChevronRightIcon} size={18} className="text-muted-foreground" />
          </View>
          {segments.length ? (
            <View className="gap-3">
              <View className="h-2 flex-row gap-0.5 overflow-hidden rounded-full">
                {segments.map((s, i) => (
                  <View key={s.name} style={{ flex: s.amount, minWidth: 4, backgroundColor: SPEND_PALETTE[i] }} />
                ))}
              </View>
              <View className="gap-1.5">
                {segments.map((s, i) => (
                  <View key={s.name} className="flex-row items-center gap-2">
                    <View className="size-2 rounded-full" style={{ backgroundColor: SPEND_PALETTE[i] }} />
                    <Text variant="secondary" tone="default" className="min-w-0 flex-1" numberOfLines={1}>{s.name}</Text>
                    <Text variant="secondary" tone="default" weight="medium" style={tabular}>{money(s.amount)}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <Text variant="secondary">
              {summary.totalSpent < 0 ? "Refunds are higher than spending this month." : "No categorized spending yet."}
            </Text>
          )}
        </Pressable>
        {inbox > 0 ? (
          <>
            <FinanceDivider inset={0} />
            <Pressable accessibilityRole="button" accessibilityLabel={`${money(inbox)} uncategorized`}
              onPress={onOpenInbox} className="min-h-11 flex-row items-center justify-between gap-3 px-4 py-2.5 active:bg-muted/60">
              <Text variant="secondary" className="min-w-0 flex-1">Plus {money(inbox)} uncategorized</Text>
              <Text variant="secondary" weight="medium" tone="default">Categorize</Text>
            </Pressable>
          </>
        ) : null}
      </FinanceCard>

      <View className="flex-row gap-3">
        <Tile label="Bills" onPress={onOpenPlan}
          value={bills.length ? money(expected) : "None"}
          detail={bills.length ? `${money(paid)} paid this month` : "Add recurring bills"}>
          {expected > 0 ? <ProgressBar value={Math.min(1, paid / expected)} /> : null}
        </Tile>
        <Tile label="Net balance" onPress={onOpenAccounts} value={money(net)}
          detail={`${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}`} />
      </View>
    </View>
  );
}

export function NeedsAttentionCard({ needsReconnectCount, bankChanges, noBanks, inboxSpent, reviewCount,
  onOpenBanks, onOpenInbox, onOpenReconcile }: {
  readonly needsReconnectCount: number;
  readonly bankChanges: number;
  readonly noBanks: boolean;
  readonly inboxSpent: number;
  readonly reviewCount: number;
  readonly onOpenBanks: () => void;
  readonly onOpenInbox: () => void;
  readonly onOpenReconcile: () => void;
}) {
  const rows: { key: string; title: string; subtitle: string; icon: LucideIcon; warn?: boolean; onPress: () => void }[] = [];
  if (needsReconnectCount > 0) rows.push({ key: "reconnect", title: "Reconnect bank", icon: AlertCircleIcon, warn: true,
    subtitle: `${needsReconnectCount} ${needsReconnectCount === 1 ? "connection needs" : "connections need"} you to sign in`, onPress: onOpenBanks });
  if (bankChanges > 0) rows.push({ key: "changes", title: "Check bank changes", icon: LandmarkIcon, warn: true,
    subtitle: `${bankChanges} ${bankChanges === 1 ? "change" : "changes"} to review`, onPress: onOpenBanks });
  if (noBanks) rows.push({ key: "banks", title: "Connect a bank", icon: LandmarkIcon,
    subtitle: "Import new transactions automatically", onPress: onOpenBanks });
  if (inboxSpent > 0) rows.push({ key: "inbox", title: "Categorize transactions", icon: ReceiptIcon,
    subtitle: `${money(inboxSpent)} uncategorized this month`, onPress: onOpenInbox });
  if (reviewCount > 0) rows.push({ key: "review", title: "Review transactions", icon: ListChecksIcon,
    subtitle: `${reviewCount.toLocaleString("en-US")} ${reviewCount === 1 ? "transaction needs" : "transactions need"} review`, onPress: onOpenReconcile });
  if (!rows.length) return null;
  return (
    <FinanceSection title="To do">
      <FinanceCard flush>
        {rows.map((row, i) => (
          <FinanceRow key={row.key} divider={i > 0} title={row.title} subtitle={row.subtitle} onPress={row.onPress}
            leading={<FinanceIcon icon={row.icon} tone={row.warn ? "warning" : "muted"} />} />
        ))}
      </FinanceCard>
    </FinanceSection>
  );
}

export function RecentTransactionsCard({ transactions, loading, onSeeAll, onRefresh, detailStaleReason }: {
  readonly transactions: readonly FinancesTransaction[];
  readonly loading?: boolean;
  readonly onSeeAll: () => void;
  readonly onRefresh: () => void;
  readonly detailStaleReason?: string;
}) {
  const [detail, setDetail] = useState<FinancesTransaction | null>(null);
  return (
    <FinanceSection title="Recent transactions"
      action={{ label: "See all", accessibilityLabel: "See all transactions", onPress: onSeeAll }}>
      <FinanceCard flush>
        {loading && transactions.length === 0 ? (
          <View className="gap-4 p-4">
            {[0, 1, 2].map((i) => (
              <View key={i} className="flex-row items-center gap-3">
                <View className="size-9 rounded-full bg-muted" />
                <View className="flex-1 gap-1.5">
                  <View className="h-3.5 w-36 rounded-full bg-muted" />
                  <View className="h-3 w-24 rounded-full bg-muted/70" />
                </View>
              </View>
            ))}
          </View>
        ) : transactions.length === 0 ? (
          <FinanceEmpty title="No transactions yet" detail="New activity from your banks will show up here." />
        ) : transactions.map((txn, i) => (
          <TransactionRow key={txn.id} row={txn} showDate divider={i > 0} onPress={() => setDetail(txn)} />
        ))}
      </FinanceCard>
      {detail && <TransactionDetailSheet key={detail.id} transaction={detail}
        onClose={() => setDetail(null)} onRefresh={onRefresh} staleReason={detailStaleReason} />}
    </FinanceSection>
  );
}

export function FinancesOverviewSkeleton() {
  return (
    <View className="gap-3">
      <FinanceCard className="gap-3">
        <View className="h-3.5 w-24 rounded-full bg-muted" />
        <View className="h-8 w-36 rounded-lg bg-muted" />
        <View className="h-2 rounded-full bg-muted/70" />
      </FinanceCard>
      <View className="flex-row gap-3">
        {[0, 1].map((i) => (
          <FinanceCard key={i} className="flex-1 gap-2">
            <View className="h-3.5 w-16 rounded-full bg-muted" />
            <View className="h-6 w-24 rounded-lg bg-muted" />
          </FinanceCard>
        ))}
      </View>
    </View>
  );
}
