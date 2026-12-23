import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceRegister, useFinanceState } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { FinancesIncomePanel } from "@/components/finances/finances-income-panel";
import { FinancesBudgetPanel } from "@/components/finances/finances-budget-panel";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { FinancesOnboarding } from "@/components/finances/finances-onboarding";
import {
  FinancesBentoGrid,
  FinancesOverviewSkeleton,
  FinancesSyncBar,
  NeedsAttentionCard,
  RecentTransactionsCard,
} from "@/components/finances/finances-overview-cards";
import {
  FinancesSubnav,
  type FinancesTab,
} from "@/components/finances/finances-subnav";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { ErrorState } from "@/components/ui/error-state";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import {
  fetchFinanceAccounts,
  fetchFinancesTransactions,
  fetchMonthSpendSummary,
  syncAllPlaidFeeds,
  type BankFeed,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { useBankProgress } from "@/src/use-bank-progress";
import { bankSummary } from "@/src/bank-progress";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import {
  PLAID_OPEN_SYNC_DEBOUNCE_MS,
  buildPlaidFeedsFreshness,
} from "../../../lib/finance/plaid-freshness";

const FINANCES_STALE_MS = 5 * 60_000;
const RECENT_TXNS_PARAMS = "limit=5";

function paramOne(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function currentYearMonth(d = new Date()) {
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

/**
 * Finances hub: Overview | Budget | Taxes with native stack pushes
 * into Spending, Bills & Plan, Accounts, Transactions, and Reconcile.
 */
export function FinancesHubBody({
  scrollable = false,
  initialTab = "overview",
}: {
  readonly scrollable?: boolean;
  readonly initialTab?: FinancesTab;
} = {}) {
  const now = useMemo(() => currentYearMonth(), []);
  const { offline } = useNetworkStatus();
  const { pending } = useFinanceState();
  const queryClient = useQueryClient();
  const openFinance = useFinancePush();
  const params = useLocalSearchParams<{
    tab?: string | string[];
    from?: string | string[];
    to?: string | string[];
    accountId?: string | string[];
    entityId?: string | string[];
    categoryId?: string | string[];
    spendOnly?: string | string[];
    inboxOnly?: string | string[];
    year?: string | string[];
    month?: string | string[];
  }>();
  const tabParam = paramOne(params.tab);
  const tab: FinancesTab = tabParam === "budget" || tabParam === "overview" ? tabParam :
    ["taxes", "tax", "income"].includes(tabParam ?? "") ? "taxes" : initialTab;
  const year = Number(paramOne(params.year));
  const month = Number(paramOne(params.month));
  const budgetYear = Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : now.year;
  const budgetMonth = Number.isInteger(month) && month >= 1 && month <= 12 ? month : now.month;
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState(false);
  const appliedDeepLink = useRef(false);
  const openSyncAtRef = useRef(0);
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  // Backwards-compatible handling for legacy ?tab=... and transaction deep links.
  useEffect(() => {
    if (appliedDeepLink.current) return;
    const tabParam = paramOne(params.tab);
    const from = paramOne(params.from);
    const to = paramOne(params.to);
    const accountId = paramOne(params.accountId);
    const entityId = paramOne(params.entityId);
    const yearParam = paramOne(params.year);
    const monthParam = paramOne(params.month);
    if (!tabParam && !from && !to && !accountId && !entityId) return;
    appliedDeepLink.current = true;

    if (tabParam === "budget" || tabParam === "overview" || tabParam === "taxes" || tabParam === "tax" || tabParam === "income") {
      return;
    }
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
      openFinance(query ? `/finances/transactions?${query}` : "/finances/accounts");
    }
  }, [openFinance, params]);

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
  useBankProgress(feeds, offline || onboarding);
  const freshness = useMemo(() => feeds.length ? buildPlaidFeedsFreshness(feeds) : null, [feeds]);

  // Fetch current-month spend summary and recent transactions in parallel with
  // accounts so Overview renders immediately with zero waterfall delay.
  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(now.year, now.month, undefined),
    queryFn: () =>
      fetchMonthSpendSummary({
        year: now.year,
        month: now.month,
      }),
    placeholderData: keepPreviousData,
    staleTime: FINANCES_STALE_MS,
    enabled: tab === "overview" && hasLedger,
  });

  const recentTxnsQuery = useQuery({
    queryKey: queryKeys.financesTransactions(RECENT_TXNS_PARAMS),
    queryFn: () =>
      fetchFinancesTransactions(new URLSearchParams(RECENT_TXNS_PARAMS)),
    placeholderData: keepPreviousData,
    staleTime: FINANCES_STALE_MS,
    enabled: tab === "overview" && hasLedger,
  });
  const recentLocal = useFinanceRegister(RECENT_TXNS_PARAMS, recentTxnsQuery);

  const scheduleOpenSync = useCallback(
    (currentFeeds: BankFeed[]) => {
      if (currentFeeds.length === 0) return;
      const nowMs = Date.now();
      if (nowMs - openSyncAtRef.current < PLAID_OPEN_SYNC_DEBOUNCE_MS) return;
      openSyncAtRef.current = nowMs;
      void syncAllPlaidFeeds({ allowRefresh: false })
        .then(({ failCount }) => {
          setSyncError(failCount ? "Some banks couldn’t update. Check Connected banks." : null);
          void invalidateFinanceQueries(queryClient);
        })
        .catch(() => {
          setSyncError("Couldn’t check for new activity. Showing saved data.");
        });
    },
    [queryClient],
  );

  const handleManualSync = useCallback(() => {
    if (offline || syncing || feeds.length === 0) return;
    setSyncError(null);
    setSyncing(true);
    void syncAllPlaidFeeds({ allowRefresh: true })
      .then(({ failCount }) => {
        if (failCount) setSyncError("Some banks couldn’t update. Check Connected banks.");
        return invalidateFinanceQueries(queryClient);
      })
      .catch(() => {
        setSyncError("Couldn’t update banks. Showing saved data.");
      })
      .finally(() => {
        setSyncing(false);
      });
  }, [queryClient, feeds.length, offline, syncing]);

  useEffect(() => {
    if (offline || effectiveHasFeeds !== true) return;
    if (feeds.length === 0) return;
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
  const reconcileAccountCount = useMemo(
    () => accounts.filter((a) => a.needsReconcile).length,
    [accounts],
  );

  const showSummaryOfflineEmpty =
    offline && summary === undefined && !summaryQuery.isFetching;
  const loading = summaryQuery.isPending && summary === undefined;
  const showError =
    showQueryErrorBanner(offline, summaryQuery.error) && !summary;

  const subnav = <FinancesSubnav tab={tab} onTabChange={next => router.setParams({ tab: next })} />;
  const horizontalPad = scrollable ? 20 : 0;
  const bottomPad = hubListContentBottom({ withFab: false });

  const accountsOfflineEmpty =
    offline &&
    !accountsQuery.data && !summary &&
    !accountsQuery.isFetching;

  if (accountsOfflineEmpty) {
    const offlineBody = (
      <View style={{ gap: 12, paddingTop: 8 }}>
        <ErrorState variant="offline" compact />
      </View>
    );
    if (scrollable) {
      return (
        <ScrollView
          style={{ flex: 1, backgroundColor }}
          contentContainerStyle={{
            paddingHorizontal: horizontalPad,
            paddingBottom: bottomPad,
          }}
          contentInsetAdjustmentBehavior="automatic"
        >
          {offlineBody}
        </ScrollView>
      );
    }
    return offlineBody;
  }

  if (tab === "overview" && !offline && (onboarding || !hasLedger)) {
    const onboard = (
      <View style={{ gap: 16 }}>
        {!onboarding && subnav}
        <FinancesOnboarding
          onStart={() => setOnboarding(true)}
          onComplete={() => {
            setOnboarding(false);
            void accountsQuery.refetch().then((result) => {
              const nextFeeds = result.data?.feeds ?? [];
              if (nextFeeds.length > 0) {
                scheduleOpenSync(nextFeeds);
              }
              void summaryQuery.refetch();
              void recentTxnsQuery.refetch();
            });
          }}
        />
      </View>
    );
    if (scrollable) {
      return (
        <ScrollView
          style={{ flex: 1, backgroundColor }}
          contentContainerStyle={{
            paddingHorizontal: horizontalPad,
            paddingBottom: bottomPad,
            paddingTop: 8,
          }}
          contentInsetAdjustmentBehavior="automatic"
          showsVerticalScrollIndicator={false}
        >
          {onboard}
        </ScrollView>
      );
    }
    return onboard;
  }

  const panels = (
    <>
      <OfflineBanner compact className="px-0" />
      {pending && <Text variant="secondary">{tab === "budget"
        ? "Budget excludes local edits waiting to sync."
        : "Totals include local edits waiting to sync."}</Text>}
      {subnav}

      {tab === "overview" ? (
        <View style={{ gap: 16 }}>
          {showQueryErrorBanner(offline, accountsQuery.error) ? (
            <RetryBanner
              message="Couldn’t refresh accounts."
              onPress={() => void accountsQuery.refetch()}
            />
          ) : null}
          {effectiveHasFeeds && !offline ? (
            <FinancesSyncBar
              freshness={freshness}
              status={bankSummary(feeds)}
              syncing={syncing}
              onSyncNow={handleManualSync}
              onManageBanks={() => openFinance("/finances/connections")}
            />
          ) : null}
          {syncError && !offline && feeds.length ? (
            <RetryBanner message={syncError} onPress={handleManualSync} />
          ) : null}
          {!offline && (effectiveHasFeeds === false || feeds.some(f => f.reviewCount)) ? (
            <RetryBanner
              message={feeds.length ? "Bank changes need review. Open Connected banks." : "No active bank feeds. Manage connections."}
              onPress={() => openFinance("/finances/connections")}
            />
          ) : null}
          {summary ? (
            <>
              <FinancesBentoGrid
                summary={summary}
                accounts={accounts}
                onOpenSpending={() => openFinance("/finances/spend")}
                onOpenAccounts={() => openFinance("/finances/accounts")}
                onOpenInbox={openMonthInbox}
                onOpenPlan={() => openFinance("/finances/bills")}
              />

              <NeedsAttentionCard
                needsReconnectCount={freshness?.needsReconnectCount ?? 0}
                inboxSpent={summary.inboxSpent ?? 0}
                inboxSpentLabel={summary.inboxSpentLabel}
                reconcileAccountCount={reconcileAccountCount}
                onOpenBanks={() => openFinance("/finances/connections")}
                onOpenInbox={openMonthInbox}
                onOpenReconcile={() => openFinance("/finances/reconcile")}
              />

              {showQueryErrorBanner(offline, recentTxnsQuery.error) ? (
                <RetryBanner
                  message="Couldn’t refresh recent transactions."
                  onPress={() => void recentTxnsQuery.refetch()}
                />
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
          ) : showSummaryOfflineEmpty ? (
            <ErrorState variant="offline" compact />
          ) : loading ? (
            <FinancesOverviewSkeleton />
          ) : showError ? (
            <RetryBanner
              message={queryErrorMessage(
                summaryQuery.error,
                "Failed to load finances.",
              )}
              onPress={() => void summaryQuery.refetch()}
            />
          ) : (
            <FinancesOverviewSkeleton />
          )}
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
          initialYear={Number(paramOne(params.year))}
          accountId={paramOne(params.tab) === "income" ? paramOne(params.accountId) : undefined}
          entityId={paramOne(params.tab) === "income" ? paramOne(params.entityId) : undefined}
        />
      )}
    </>
  );

  if (scrollable) {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: horizontalPad,
          paddingBottom: bottomPad,
          gap: 16,
          paddingTop: 4,
        }}
        contentInsetAdjustmentBehavior="automatic"
      >
        {panels}
      </ScrollView>
    );
  }

  return (
    <View
      style={{
        paddingBottom: bottomPad,
        gap: 16,
      }}
    >
      {panels}
    </View>
  );
}
