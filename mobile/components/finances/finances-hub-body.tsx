import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { FinancesIncomePanel } from "@/components/finances/finances-income-panel";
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
import {
  fetchFinanceAccounts,
  fetchFinancesTransactions,
  fetchMonthSpendSummary,
  syncAllPlaidFeeds,
  type BankFeed,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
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
 * Finances hub: calm 2-tab Overview | Taxes view with native stack pushes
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
  const openFinance = useFinancePush();
  const params = useLocalSearchParams<{
    tab?: string | string[];
    from?: string | string[];
    to?: string | string[];
    accountId?: string | string[];
    year?: string | string[];
    month?: string | string[];
  }>();
  const [tab, setTab] = useState<FinancesTab>(() =>
    ["taxes", "tax", "income"].includes(paramOne(params.tab) ?? "") ? "taxes" : initialTab,
  );
  const [syncing, setSyncing] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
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
    const yearParam = paramOne(params.year);
    const monthParam = paramOne(params.month);
    if (!tabParam && !from && !to && !accountId) return;
    appliedDeepLink.current = true;

    if (tabParam === "taxes" || tabParam === "tax" || tabParam === "income") {
      return;
    }
    if (tabParam === "plan") {
      openFinance("/finances/bills");
      return;
    }
    if (tabParam === "reconcile") {
      openFinance("/finances/reconcile", accountId);
      return;
    }
    if (tabParam === "spend") {
      const qs = new URLSearchParams();
      if (yearParam) qs.set("year", yearParam);
      if (monthParam) qs.set("month", monthParam);
      const query = qs.toString();
      openFinance(`/finances/spend${query ? `?${query}` : ""}`, accountId);
      return;
    }
    if (tabParam === "accounts" || from || to || accountId) {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      if (accountId) qs.set("accountId", accountId);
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
    enabled: tab === "overview" && effectiveHasFeeds !== false,
  });

  const recentTxnsQuery = useQuery({
    queryKey: queryKeys.financesTransactions(RECENT_TXNS_PARAMS),
    queryFn: () =>
      fetchFinancesTransactions(new URLSearchParams(RECENT_TXNS_PARAMS)),
    placeholderData: keepPreviousData,
    staleTime: FINANCES_STALE_MS,
    enabled: tab === "overview" && effectiveHasFeeds !== false,
  });

  const scheduleOpenSync = useCallback(
    (currentFeeds: BankFeed[]) => {
      if (currentFeeds.length === 0) return;
      const nowMs = Date.now();
      if (nowMs - openSyncAtRef.current < PLAID_OPEN_SYNC_DEBOUNCE_MS) return;
      openSyncAtRef.current = nowMs;
      void syncAllPlaidFeeds({ allowRefresh: false })
        .then(() => {
          void accountsQuery.refetch();
          void summaryQuery.refetch();
          void recentTxnsQuery.refetch();
        })
        .catch(() => {
          // Silent catch-up — keep cached figures visible.
        });
    },
    [accountsQuery, recentTxnsQuery, summaryQuery],
  );

  const handleManualSync = useCallback(() => {
    if (offline || syncing || feeds.length === 0) return;
    setSyncFailed(false);
    setSyncing(true);
    void syncAllPlaidFeeds({ allowRefresh: true })
      .then(() => {
        return Promise.all([
          accountsQuery.refetch({ throwOnError: true }),
          summaryQuery.refetch({ throwOnError: true }),
          recentTxnsQuery.refetch({ throwOnError: true }),
        ]);
      })
      .catch(() => {
        setSyncFailed(true);
      })
      .finally(() => {
        setSyncing(false);
      });
  }, [accountsQuery, feeds.length, offline, recentTxnsQuery, summaryQuery, syncing]);

  useEffect(() => {
    if (offline || effectiveHasFeeds !== true) return;
    if (feeds.length === 0) return;
    const timeoutId = setTimeout(() => scheduleOpenSync(feeds), 600);
    return () => clearTimeout(timeoutId);
    // Mount / first linked: deferred silent background sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveHasFeeds, offline]);

  const summary = summaryQuery.data;
  const recentTransactions = useMemo(
    () => (recentTxnsQuery.data?.items ?? []).slice(0, 5),
    [recentTxnsQuery.data],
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

  const subnav = <FinancesSubnav tab={tab} onTabChange={setTab} />;
  const horizontalPad = scrollable ? 20 : 0;
  const bottomPad = hubListContentBottom({ withFab: false });

  const accountsOfflineEmpty =
    offline &&
    ((!accountsQuery.data && !summary) || effectiveHasFeeds === false) &&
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

  if (effectiveHasFeeds === false) {
    const onboard = (
      <FinancesOnboarding
        onComplete={() => {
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
              syncing={syncing}
              onSyncNow={handleManualSync}
              onManageBanks={() => router.push("/settings/money" as never)}
            />
          ) : null}
          {syncFailed && !offline ? (
            <RetryBanner message="Couldn’t sync banks." onPress={handleManualSync} />
          ) : null}
          {summary ? (
            <>
              <FinancesBentoGrid
                summary={summary}
                accounts={accounts}
                onOpenSpending={() => openFinance("/finances/spend")}
                onOpenAccounts={() => openFinance("/finances/accounts")}
                onOpenInbox={() => openFinance("/finances/transactions?inboxOnly=1")}
                onOpenPlan={() => openFinance("/finances/bills")}
              />

              <NeedsAttentionCard
                needsReconnectCount={freshness?.needsReconnectCount ?? 0}
                inboxSpent={summary.inboxSpent ?? 0}
                inboxSpentLabel={summary.inboxSpentLabel}
                reconcileAccountCount={reconcileAccountCount}
                onOpenBanks={() =>
                  router.push("/settings/money/bank-feeds" as never)
                }
                onOpenInbox={() => openFinance("/finances/transactions?inboxOnly=1")}
                onOpenReconcile={() => openFinance("/finances/reconcile")}
              />

              {showQueryErrorBanner(offline, recentTxnsQuery.error) ? (
                <RetryBanner
                  message="Couldn’t refresh recent transactions."
                  onPress={() => void recentTxnsQuery.refetch()}
                />
              ) : null}
              {recentTxnsQuery.data || recentTxnsQuery.isFetching ? (
                <RecentTransactionsCard
                  transactions={recentTransactions}
                  loading={recentTxnsQuery.isPending}
                  onSeeAll={() => openFinance("/finances/transactions")}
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
      ) : (
        <FinancesIncomePanel />
      )}
    </>
  );

  if (scrollable) {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor }}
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
