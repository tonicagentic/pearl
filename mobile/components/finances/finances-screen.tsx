import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react-native";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { FinancesAccountsPanel } from "@/components/finances/finances-accounts-screen";
import { FinancesClassifyScreen } from "@/components/finances/finances-classify-screen";
import { FinancesConnectionsPanel } from "@/components/finances/finances-connections-screen";
import { FinancesReconcilePanel } from "@/components/finances/finances-reconcile-screen";
import {
  FinancesSubnav,
  type FinancesTab,
} from "@/components/finances/finances-subnav";
import {
  FinancesTransactionList,
  type FinancesTxnListFilters,
} from "@/components/finances/finances-transaction-list";
import { SpendCategoryList } from "@/components/finances/spend-category-list";
import { SpendSankey } from "@/components/finances/spend-sankey";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { TasksScreen } from "@/components/tasks/tasks-screen";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { FINANCES_AREA_ROOT } from "@/src/finance-tasks";
import {
  fetchFinanceAccounts,
  fetchMonthSpendSummary,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import { buildSpendSankeyGraph } from "@/src/spend-sankey";

function currentYearMonth(d = new Date()) {
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function shiftMonth(year: number, month: number, delta: number) {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function monthLabel(year: number, month: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(new Date(year, month - 1, 1));
}

/** Drawer → Finances: one view with in-place tabs (project / goal style). */
export function FinancesScreen({
  initialTab = "spend",
}: {
  readonly initialTab?: FinancesTab;
} = {}) {
  const now = currentYearMonth();
  const { offline } = useNetworkStatus();
  const [tab, setTab] = useState<FinancesTab>(initialTab);
  const [year, setYear] = useState(now.year);
  const [month, setMonth] = useState(now.month);
  const [txnFilters, setTxnFilters] = useState<FinancesTxnListFilters>({});
  const [reconcileAccountId, setReconcileAccountId] = useState("");
  const [spendAccountId, setSpendAccountId] = useState("");
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;

  const accountsQuery = useQuery({
    queryKey: ["finances-accounts"],
    queryFn: fetchFinanceAccounts,
    staleTime: 60_000,
    enabled: tab === "spend",
  });
  const spendAccounts = accountsQuery.data?.accounts ?? [];

  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(year, month, spendAccountId || undefined),
    queryFn: () =>
      fetchMonthSpendSummary({
        year,
        month,
        accountId: spendAccountId || undefined,
      }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    enabled: tab === "spend",
  });

  const summary = summaryQuery.data;
  const loading = summaryQuery.isPending && summary === undefined;
  const showError =
    showQueryErrorBanner(offline, summaryQuery.error) && !summary;

  const graph = useMemo(
    () =>
      summary
        ? buildSpendSankeyGraph(summary, {
            accountId: spendAccountId || null,
          })
        : null,
    [summary, spendAccountId],
  );

  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const nextDisabled =
    next.year > now.year ||
    (next.year === now.year && next.month > now.month);

  const openTransactions = (filters: FinancesTxnListFilters = {}) => {
    setTxnFilters(filters);
    setTab("transactions");
  };

  const openReconcile = (accountId: string) => {
    setReconcileAccountId(accountId);
    setTab("reconcile");
  };

  const subnav = <FinancesSubnav tab={tab} onTabChange={setTab} />;

  if (tab === "tasks") {
    return (
      <TasksScreen
        leading="drawer"
        title="Finances"
        header={subnav}
        areaRootName={FINANCES_AREA_ROOT}
        defaultAreaName={FINANCES_AREA_ROOT}
      />
    );
  }

  return (
    <ScreenChrome title="Finances" leading="drawer">
      {tab === "transactions" ? (
        <View style={{ flex: 1, backgroundColor }}>
          <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>{subnav}</View>
          <FinancesTransactionList
            filters={txnFilters}
            onFiltersChange={setTxnFilters}
          />
        </View>
      ) : tab === "classify" ? (
        <View style={{ flex: 1, backgroundColor }}>
          <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>{subnav}</View>
          <FinancesClassifyScreen />
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1, backgroundColor }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
          contentInsetAdjustmentBehavior="automatic"
        >
          {subnav}

          {tab === "spend" ? (
            <>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 16,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous month"
                  onPress={() => {
                    setYear(prev.year);
                    setMonth(prev.month);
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
                  }}
                >
                  <Icon as={ChevronLeftIcon} className="size-4 text-foreground" />
                </Pressable>
                <Text variant="body" weight="semibold">
                  {monthLabel(year, month)}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next month"
                  disabled={nextDisabled}
                  onPress={() => {
                    if (nextDisabled) return;
                    setYear(next.year);
                    setMonth(next.month);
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
                  <Icon
                    as={ChevronRightIcon}
                    className="size-4 text-foreground"
                  />
                </Pressable>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 16 }}
                contentContainerStyle={{ gap: 8, paddingRight: 8 }}
              >
                <Pressable
                  onPress={() => setSpendAccountId("")}
                  style={{
                    borderWidth: 1,
                    borderColor,
                    borderRadius: 999,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    opacity: spendAccountId ? 0.7 : 1,
                  }}
                >
                  <Text
                    variant="caption"
                    weight="medium"
                    style={{ color: foregroundColor }}
                  >
                    All accounts
                  </Text>
                </Pressable>
                {spendAccounts.map((a) => (
                  <Pressable
                    key={a.id}
                    onPress={() => setSpendAccountId(a.id)}
                    style={{
                      borderWidth: 1,
                      borderColor,
                      borderRadius: 999,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      opacity: spendAccountId === a.id ? 1 : 0.7,
                    }}
                  >
                    <Text
                      variant="caption"
                      weight="medium"
                      style={{ color: foregroundColor }}
                    >
                      {a.name}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              {loading ? (
                <View style={{ paddingVertical: 40, alignItems: "center" }}>
                  <ActivityIndicator />
                </View>
              ) : showError ? (
                <Pressable onPress={() => void summaryQuery.refetch()}>
                  <Text variant="secondary" style={{ color: mutedColor }}>
                    {queryErrorMessage(
                      summaryQuery.error,
                      "Failed to load finances.",
                    )}
                  </Text>
                </Pressable>
              ) : summary && graph && graph.nodes.length > 0 ? (
                <View style={{ gap: 20 }}>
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
                        Spend by category
                      </Text>
                      <Text variant="title" weight="semibold">
                        {summary.totalSpentLabel}
                      </Text>
                    </View>
                    <SpendSankey
                      graph={graph}
                      onOpenTransactions={(filters) =>
                        openTransactions(filters)
                      }
                    />
                  </View>
                  <SpendCategoryList summary={summary} />
                </View>
              ) : summary ? (
                <Text variant="body" tone="muted" className="py-8 text-center">
                  No spending this month.
                </Text>
              ) : summaryQuery.isFetching ? (
                <View style={{ paddingVertical: 40, alignItems: "center" }}>
                  <ActivityIndicator />
                </View>
              ) : null}
            </>
          ) : null}

          {tab === "reconcile" ? (
            <FinancesReconcilePanel initialAccountId={reconcileAccountId} />
          ) : null}

          {tab === "connections" ? (
            <FinancesConnectionsPanel onReconcileAccount={openReconcile} />
          ) : null}

          {tab === "accounts" ? <FinancesAccountsPanel /> : null}
        </ScrollView>
      )}
    </ScreenChrome>
  );
}
