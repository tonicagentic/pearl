import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react-native";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { FinancesIncomePanel } from "@/components/finances/finances-income-panel";
import { FinancesPlanPanel } from "@/components/finances/finances-plan-panel";
import { FinancesReconcilePanel } from "@/components/finances/finances-reconcile-panel";
import {
  FinancesSubnav,
  type FinancesTab,
} from "@/components/finances/finances-subnav";
import {
  FinancesTransactionList,
  type FinancesTxnListFilters,
} from "@/components/finances/finances-transaction-list";
import { SpendBillsSection } from "@/components/finances/spend-bills-section";
import { SpendCategoryList } from "@/components/finances/spend-category-list";
import { SpendSankey } from "@/components/finances/spend-sankey";
import {
  HOME_TAB_BAR_FADE,
  HOME_TAB_BAR_ROW,
} from "@/components/home/home-tab-bar";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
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

const FINANCES_TAB_KEYS = new Set<FinancesTab>([
  "spend",
  "income",
  "plan",
  "accounts",
  "reconcile",
]);

function parseFinancesTab(raw: string | undefined): FinancesTab | null {
  if (!raw) return null;
  if (raw === "tax") return "income";
  if (!FINANCES_TAB_KEYS.has(raw as FinancesTab)) return null;
  return raw as FinancesTab;
}

function paramOne(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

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

/**
 * Finances tabs and panels (drawer screen + home overview carousel).
 * Pass `scrollable` when this body owns vertical scroll on the screen.
 */
export function FinancesHubBody({
  scrollable = false,
  initialTab = "spend",
}: {
  readonly scrollable?: boolean;
  readonly initialTab?: FinancesTab;
} = {}) {
  const now = currentYearMonth();
  const { offline } = useNetworkStatus();
  const params = useLocalSearchParams<{
    tab?: string | string[];
    from?: string | string[];
    to?: string | string[];
    accountId?: string | string[];
    year?: string | string[];
    month?: string | string[];
  }>();
  const [tab, setTab] = useState<FinancesTab>(initialTab);
  const [year, setYear] = useState(now.year);
  const [month, setMonth] = useState(now.month);
  const [txnFilters, setTxnFilters] = useState<FinancesTxnListFilters>({});
  const [spendAccountId, setSpendAccountId] = useState("");
  const appliedDeepLink = useRef(false);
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

  useEffect(() => {
    if (appliedDeepLink.current) return;
    const tabParam = paramOne(params.tab);
    const from = paramOne(params.from);
    const to = paramOne(params.to);
    const accountId = paramOne(params.accountId);
    const yearParam = paramOne(params.year);
    const monthParam = paramOne(params.month);
    const hasTxnDeepLink = Boolean(from || to || accountId || tabParam);
    if (!hasTxnDeepLink) return;
    appliedDeepLink.current = true;

    const parsedTab = parseFinancesTab(tabParam);
    if (parsedTab) {
      setTab(parsedTab);
    } else if (from || to || accountId) {
      setTab("accounts");
    }

    if (from || to || accountId) {
      setTxnFilters({
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(accountId ? { accountId } : {}),
      });
    }
    if (yearParam && /^\d{4}$/.test(yearParam)) {
      setYear(Number(yearParam));
    }
    if (monthParam && /^(1[0-2]|[1-9])$/.test(monthParam)) {
      setMonth(Number(monthParam));
    }
  }, [params]);

  const accountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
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
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 1);
    const monthFrom =
      summary?.from?.slice(0, 10) ?? start.toISOString().slice(0, 10);
    const monthTo =
      summary?.to?.slice(0, 10) ?? end.toISOString().slice(0, 10);
    setTxnFilters({
      year: String(year),
      month: String(month),
      from: monthFrom,
      to: monthTo,
      ...filters,
    });
    setTab("accounts");
  };

  const openInboxReview = () => {
    openTransactions({ inboxOnly: "1" });
  };

  const onTabChange = (next: FinancesTab) => {
    if (next === "accounts") {
      const hasScope = Boolean(
        txnFilters.from ||
          txnFilters.to ||
          txnFilters.inboxOnly ||
          txnFilters.categoryId ||
          txnFilters.groupId ||
          txnFilters.accountId,
      );
      if (!hasScope) {
        openTransactions({});
        return;
      }
    }
    setTab(next);
  };

  const subnav = <FinancesSubnav tab={tab} onTabChange={onTabChange} />;
  const horizontalPad = scrollable ? 20 : 0;

  if (tab === "accounts") {
    return (
      <View
        style={{
          flex: scrollable ? 1 : undefined,
          backgroundColor: scrollable ? backgroundColor : undefined,
        }}
      >
        <View style={{ paddingHorizontal: horizontalPad, paddingTop: 8 }}>
          {subnav}
        </View>
        <FinancesTransactionList
          filters={txnFilters}
          onFiltersChange={setTxnFilters}
        />
      </View>
    );
  }

  const panels = (
    <>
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
          ) : summary ? (
            <View style={{ gap: 20 }}>
              {(summary.inboxSpent ?? 0) > 0.0001 ? (
                <View
                  style={{
                    borderWidth: 1,
                    borderColor,
                    borderRadius: 12,
                    padding: 14,
                    gap: 10,
                  }}
                >
                  <Text variant="secondary" tone="muted">
                    <Text weight="medium" style={{ color: foregroundColor }}>
                      {summary.inboxSpentLabel ?? "Inbox"}
                    </Text>{" "}
                    still needs a category and is not in the spend total.
                  </Text>
                  <Pressable onPress={openInboxReview}>
                    <Text variant="caption" weight="medium">
                      Review inbox
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              {graph && graph.nodes.length > 0 ? (
                <>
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
                      onOpenTransactions={(filters) => openTransactions(filters)}
                    />
                  </View>
                  <SpendCategoryList summary={summary} />
                </>
              ) : (
                <Text variant="body" tone="muted" className="py-4 text-center">
                  {(summary.inboxSpent ?? 0) > 0.0001
                    ? "No categorized spending this month yet."
                    : "No spending this month."}
                </Text>
              )}
              <SpendBillsSection
                summary={summary}
                onChanged={() => void summaryQuery.refetch()}
              />
            </View>
          ) : summaryQuery.isFetching ? (
            <View style={{ paddingVertical: 40, alignItems: "center" }}>
              <ActivityIndicator />
            </View>
          ) : null}
        </>
      ) : null}

      {tab === "income" ? <FinancesIncomePanel /> : null}
      {tab === "plan" ? <FinancesPlanPanel /> : null}


      {tab === "reconcile" ? <FinancesReconcilePanel /> : null}
    </>
  );

  if (scrollable) {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor }}
        contentContainerStyle={{
          paddingHorizontal: horizontalPad,
          paddingBottom: 32 + HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE,
        }}
        contentInsetAdjustmentBehavior="automatic"
      >
        {panels}
      </ScrollView>
    );
  }

  return (
    <View style={{ paddingBottom: 32 + HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE }}>
      {panels}
    </View>
  );
}