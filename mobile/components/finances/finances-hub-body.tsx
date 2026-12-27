import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { useFinancePush } from "@/components/finances/finance-navigation";
import { FINANCE_GUTTER } from "@/components/finances/finance-ui";
import { FinancesBudgetPanel } from "@/components/finances/finances-budget-panel";
import { FinancesIncomePanel } from "@/components/finances/finances-income-panel";
import { FinancesOnboarding } from "@/components/finances/finances-onboarding";
import {
  FinancesBentoGrid,
  FinancesOverviewSkeleton,
  FinancesSyncBar,
  NeedsAttentionCard,
  RecentTransactionsCard,
} from "@/components/finances/finances-overview-cards";
import { FinancesSubnav, type FinancesTab } from "@/components/finances/finances-subnav";
import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { PLAID_OPEN_SYNC_DEBOUNCE_MS, buildPlaidFeedsFreshness } from "@/lib/finance/plaid-freshness";
import { bankSummary } from "@/src/bank-progress";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import {
  fetchFinanceAccounts,
  fetchFinancesTransactions,
  fetchMonthSpendSummary,
  syncAllPlaidFeeds,
  type BankFeed,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { useFinanceQuery as useQuery, useFinanceRegister, useFinanceState } from "@/src/offline/finance-query";
import { queryErrorMessage, queryKeys, showQueryErrorBanner } from "@/src/query-client";
import { useBankProgress } from "@/src/use-bank-progress";

const FINANCES_STALE_MS = 30_000;
const RECENT_TXNS_PARAMS = "limit=5";

function paramOne(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Finances hub: Overview, Budget, and Taxes. */
export function FinancesHubBody() {
  const now = useMemo(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }, []);
  const { offline } = useNetworkStatus();
  const { pending } = useFinanceState();
  const queryClient = useQueryClient();
  const openFinance = useFinancePush();
  const params = useLocalSearchParams<Record<
    "tab" | "from" | "to" | "accountId" | "entityId" | "categoryId" | "spendOnly" | "inboxOnly" | "year" | "month",
    string | string[] | undefined
  >>();
  const tabParam = paramOne(params.tab);
  const tab: FinancesTab = tabParam === "budget" ? "budget"
    : ["taxes", "tax", "income"].includes(tabParam ?? "") ? "taxes" : "overview";
  const year = Number(paramOne(params.year));
  const month = Number(paramOne(params.month));
  const budgetYear = Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : now.year;
  const budgetMonth = Number.isInteger(month) && month >= 1 && month <= 12 ? month : now.month;
  // Budget and Taxes share the hub URL; only a tax deep link seeds the tax year.
  const [taxYear, setTaxYear] = useState(() => tab === "taxes" && year >= 2018 && year <= now.year + 1 ? year : now.year);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const appliedDeepLink = useRef(false);
  const openSyncAtRef = useRef(0);
  const backgroundColor = useCSSVariable("--color-background") as string | undefined;

  // Backwards-compatible handling for legacy ?tab=... and transaction deep links.
  useEffect(() => {
    if (appliedDeepLink.current) return;
    const from = paramOne(params.from);
    const to = paramOne(params.to);
    const accountId = paramOne(params.accountId);
    const entityId = paramOne(params.entityId);
    const yearParam = paramOne(params.year);
    const monthParam = paramOne(params.month);
    if (!tabParam && !from && !to && !accountId && !entityId) return;
    appliedDeepLink.current = true;

    if (["budget", "overview", "taxes", "tax", "income"].includes(tabParam ?? "")) return;
    if (tabParam === "plan") {
      openFinance("/finances/bills");
      return;
    }
    if (tabParam === "reconcile" || tabParam === "review") {
      openFinance("/finances/reconcile", accountId);
      return;
    }
    if (tabParam === "spend") {
      const qs = new URLSearchParams();
      if (yearParam) qs.set("year", yearParam);
      if (monthParam) qs.set("month", monthParam);
      const query = qs.toString();
      openFinance(`/finances/spend${query ? `?${query}` : ""}`, accountId, entityId);
      return;
    }
    if (tabParam === "accounts" || tabParam === "transactions" || from || to || accountId || entityId) {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      if (accountId) qs.set("accountId", accountId);
      if (entityId) qs.set("entityId", entityId);
      for (const key of ["categoryId", "spendOnly", "inboxOnly"] as const) {
        const value = paramOne(params[key]);
        if (value) qs.set(key, value);
      }
      if (yearParam) qs.set("year", yearParam);
      if (monthParam) qs.set("month", monthParam);
      const query = qs.toString();
      openFinance(query ? `/finances/transactions?${query}`
        : tabParam === "transactions" ? "/finances/transactions" : "/finances/accounts");
    }
  }, [openFinance, params, tabParam]);

  const accountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: FINANCES_STALE_MS,
  });
  const accounts = useMemo(() => accountsQuery.data?.accounts ?? [], [accountsQuery.data]);
  const feeds = useMemo(() => accountsQuery.data?.feeds ?? [], [accountsQuery.data]);
  const effectiveHasFeeds = accountsQuery.data ? feeds.length > 0 : null;
  const hasLedger = effectiveHasFeeds !== false || accounts.length > 0 ||
    !!accountsQuery.data?.archivedAccounts?.length;
  useBankProgress(feeds, offline || connecting);
  const freshness = useMemo(() => feeds.length ? buildPlaidFeedsFreshness(feeds) : null, [feeds]);

  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(now.year, now.month, undefined),
    queryFn: () => fetchMonthSpendSummary({ year: now.year, month: now.month }),
    placeholderData: keepPreviousData,
    staleTime: FINANCES_STALE_MS,
    enabled: tab === "overview" && hasLedger,
  });

  const recentTxnsQuery = useQuery({
    queryKey: queryKeys.financesTransactions(RECENT_TXNS_PARAMS),
    queryFn: () => fetchFinancesTransactions(new URLSearchParams(RECENT_TXNS_PARAMS)),
    placeholderData: keepPreviousData,
    staleTime: FINANCES_STALE_MS,
    enabled: tab === "overview" && hasLedger,
  });
  const recentLocal = useFinanceRegister(RECENT_TXNS_PARAMS, recentTxnsQuery);

  // Returning from a drill-down should pick up anything that changed meanwhile.
  const focusedOnce = useRef(false);
  useFocusEffect(useCallback(() => {
    if (!focusedOnce.current) {
      focusedOnce.current = true;
      return;
    }
    if (offline) return;
    void queryClient.refetchQueries({
      type: "active",
      stale: true,
      predicate: ({ queryKey: [key] }) => typeof key === "string" && key.startsWith("finances"),
    });
  }, [offline, queryClient]));

  const scheduleOpenSync = useCallback((currentFeeds: BankFeed[]) => {
    if (currentFeeds.length === 0) return;
    const nowMs = Date.now();
    if (nowMs - openSyncAtRef.current < PLAID_OPEN_SYNC_DEBOUNCE_MS) return;
    openSyncAtRef.current = nowMs;
    void syncAllPlaidFeeds({ allowRefresh: false })
      .then(({ failCount }) => {
        setSyncError(failCount ? "Some banks couldn’t update. Check Connected banks." : null);
        void invalidateFinanceQueries(queryClient);
      })
      .catch(() => setSyncError("Couldn’t check for new activity. Showing saved data."));
  }, [queryClient]);

  const refresh = useCallback(async () => {
    if (offline || refreshing) return;
    setRefreshing(true);
    setSyncError(null);
    try {
      if (tab === "overview" && feeds.length > 0) {
        setSyncing(true);
        try {
          const { failCount } = await syncAllPlaidFeeds({ allowRefresh: true });
          if (failCount) setSyncError("Some banks couldn’t update. Check Connected banks.");
        } catch {
          setSyncError("Couldn’t update banks. Showing saved data.");
        }
      }
      await invalidateFinanceQueries(queryClient);
    } finally {
      setSyncing(false);
      setRefreshing(false);
    }
  }, [feeds.length, offline, queryClient, refreshing, tab]);

  useEffect(() => {
    if (offline || effectiveHasFeeds !== true) return;
    const timeoutId = setTimeout(() => scheduleOpenSync(feeds), 600);
    return () => clearTimeout(timeoutId);
    // Mount / first linked: deferred silent background sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveHasFeeds, offline]);

  const summary = summaryQuery.data;
  const openMonthInbox = () => {
    if (!summary) return;
    const qs = new URLSearchParams({
      from: summary.from.slice(0, 10),
      to: summary.to.slice(0, 10),
      year: String(summary.year),
      month: String(summary.month),
      inboxOnly: "1",
      spendOnly: "1",
    });
    openFinance(`/finances/transactions?${qs.toString()}`);
  };
  const recentTransactions = useMemo(
    () => (recentLocal?.items ?? recentTxnsQuery.data?.items ?? []).slice(0, 5),
    [recentLocal, recentTxnsQuery.data],
  );
  const reviewCount = useMemo(
    () => accounts.reduce((sum, a) => sum + Math.max(0, (a.unclearedCount ?? 0) - (a.inboxCount ?? 0)), 0),
    [accounts],
  );
  const bankChanges = feeds.reduce((sum, f) => sum + (f.reviewCount ?? 0), 0);
  const openBanks = () => openFinance("/finances/connections");
  const subnav = <FinancesSubnav tab={tab} onTabChange={next => router.setParams({ tab: next })} />;

  const frame = (children: ReactNode, refreshable = true) => (
    <ScrollView
      key={tab}
      style={{ flex: 1, backgroundColor }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingHorizontal: FINANCE_GUTTER,
        paddingBottom: hubListContentBottom({ withFab: false }),
        gap: 16,
        paddingTop: 4,
      }}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={refreshable && !offline
        ? <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} /> : undefined}
    >
      {children}
    </ScrollView>
  );

  if (offline && !accountsQuery.data && !summary && !accountsQuery.isFetching) {
    return frame(<ErrorState variant="offline" compact />, false);
  }

  if (tab === "overview" && !offline && (connecting || !hasLedger)) {
    return frame(
      <>
        {!connecting && subnav}
        <FinancesOnboarding
          connecting={connecting}
          onConnectingChange={setConnecting}
          onComplete={() => {
            void accountsQuery.refetch().then((result) => {
              setConnecting(false);
              scheduleOpenSync(result.data?.feeds ?? []);
              void summaryQuery.refetch();
              void recentTxnsQuery.refetch();
            });
          }}
        />
      </>,
      false,
    );
  }

  const summaryError = showQueryErrorBanner(offline, summaryQuery.error);

  return frame(
    <>
      <OfflineBanner compact className="px-0" />
      {pending && <Text variant="secondary" className="px-1">{tab === "budget"
        ? "Budget doesn’t include edits waiting to sync."
        : "Totals include edits waiting to sync."}</Text>}
      {subnav}

      {tab === "overview" ? (
        <View className="gap-6">
          <View className="gap-3">
            {showQueryErrorBanner(offline, accountsQuery.error) ? (
              <RetryBanner message="Couldn’t refresh accounts." onPress={() => void accountsQuery.refetch()} />
            ) : null}
            {summary && summaryError ? (
              <RetryBanner message="Couldn’t refresh spending." onPress={() => void summaryQuery.refetch()} />
            ) : null}
            {syncError && !offline && feeds.length ? (
              <RetryBanner message={syncError} onPress={() => void refresh()} />
            ) : null}
            {summary ? (
              <FinancesBentoGrid
                summary={summary}
                accounts={accounts}
                onOpenSpending={() => openFinance("/finances/spend")}
                onOpenAccounts={() => openFinance("/finances/accounts")}
                onOpenInbox={openMonthInbox}
                onOpenPlan={() => openFinance("/finances/bills")}
              />
            ) : offline && !summaryQuery.isFetching ? (
              <ErrorState variant="offline" compact />
            ) : summaryError ? (
              <RetryBanner message={queryErrorMessage(summaryQuery.error, "Couldn’t load finances.")}
                onPress={() => void summaryQuery.refetch()} />
            ) : <FinancesOverviewSkeleton />}
            {effectiveHasFeeds && !offline ? (
              <FinancesSyncBar freshness={freshness} status={bankSummary(feeds)} syncing={syncing}
                onManageBanks={openBanks} />
            ) : null}
          </View>

          {summary ? (
            <>
              <NeedsAttentionCard
                needsReconnectCount={freshness?.needsReconnectCount ?? 0}
                bankChanges={offline ? 0 : bankChanges}
                noBanks={!offline && effectiveHasFeeds === false}
                inboxSpent={summary.inboxSpent ?? 0}
                reviewCount={reviewCount}
                onOpenBanks={openBanks}
                onOpenInbox={openMonthInbox}
                onOpenReconcile={() => openFinance("/finances/reconcile")}
              />
              {showQueryErrorBanner(offline, recentTxnsQuery.error) ? (
                <RetryBanner message="Couldn’t refresh recent transactions."
                  onPress={() => void recentTxnsQuery.refetch()} />
              ) : null}
              {recentLocal || recentTxnsQuery.data || recentTxnsQuery.isFetching ? (
                <RecentTransactionsCard
                  transactions={recentTransactions}
                  loading={recentTxnsQuery.isPending}
                  onSeeAll={() => openFinance("/finances/transactions")}
                  onRefresh={() => void recentTxnsQuery.refetch()}
                  detailStaleReason={recentTxnsQuery.isError ? "Refresh recent transactions before reviewing."
                    : recentLocal ? "Refreshing transactions…" : undefined}
                />
              ) : null}
            </>
          ) : null}
        </View>
      ) : tab === "budget" ? (
        <FinancesBudgetPanel
          key={`${budgetYear}-${budgetMonth}`}
          year={budgetYear}
          month={budgetMonth}
          onMonthChange={next => router.setParams({ year: String(next.year), month: String(next.month) })}
        />
      ) : (
        <FinancesIncomePanel
          year={taxYear}
          onYearChange={setTaxYear}
          accountId={tabParam === "income" ? paramOne(params.accountId) : undefined}
          entityId={tabParam === "income" ? paramOne(params.entityId) : undefined}
        />
      )}
    </>,
  );
}
