import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { FinancesIncomePanel } from "@/components/finances/finances-income-panel";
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
import {
  HOME_TAB_BAR_FADE,
  HOME_TAB_BAR_ROW,
} from "@/components/home/home-tab-bar";
import { ErrorState } from "@/components/ui/error-state";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import {
  fetchFinanceAccounts,
  fetchFinancesTransactions,
  fetchMonthSpendSummary,
  syncAllPlaidFeeds,
  type BankFeed,
  type PlaidFeedsFreshness,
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

function freshnessFromFeeds(feeds: BankFeed[]): PlaidFeedsFreshness {
  return buildPlaidFeedsFreshness(feeds);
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
  const params = useLocalSearchParams<{
    tab?: string | string[];
    from?: string | string[];
    to?: string | string[];
    accountId?: string | string[];
    year?: string | string[];
    month?: string | string[];
  }>();
  const [tab, setTab] = useState<FinancesTab>(initialTab);
  const [hasFeeds, setHasFeeds] = useState<boolean | null>(null);
  const [freshness, setFreshness] = useState<PlaidFeedsFreshness | null>(null);
  const [syncing, setSyncing] = useState(false);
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
      setTab("taxes");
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
      router.push(
        (`/more/finances/transactions${query ? `?${query}` : ""}`) as never,
      );
      return;
    }
    if (tabParam === "plan") {
      router.push("/more/finances/bills" as never);
      return;
    }
    if (tabParam === "reconcile") {
      router.push("/more/finances/reconcile" as never);
      return;
    }
    if (tabParam === "spend" && (yearParam || monthParam)) {
      const qs = new URLSearchParams();
      if (yearParam) qs.set("year", yearParam);
      if (monthParam) qs.set("month", monthParam);
      router.push(`/more/finances/spend?${qs.toString()}` as never);
    }
  }, [params]);

  const accountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: FINANCES_STALE_MS,
  });
  const accounts = accountsQuery.data?.accounts ?? [];
  const feeds = accountsQuery.data?.feeds ?? [];
  const effectiveHasFeeds =
    hasFeeds ?? (accountsQuery.data ? feeds.length > 0 : null);

  useEffect(() => {
    if (!accountsQuery.isSuccess) return;
    const linked = feeds.length > 0;
    setHasFeeds(linked);
    if (linked) {
      setFreshness(freshnessFromFeeds(feeds));
    }
  }, [accountsQuery.isSuccess, feeds]);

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
        .then((result) => {
          setFreshness(result.freshness);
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
    if (syncing || feeds.length === 0) return;
    setSyncing(true);
    void syncAllPlaidFeeds({ allowRefresh: true })
      .then((result) => {
        setFreshness(result.freshness);
        return Promise.all([
          accountsQuery.refetch(),
          summaryQuery.refetch(),
          recentTxnsQuery.refetch(),
        ]);
      })
      .catch(() => {
        // Keep cached figures visible on transient refresh error.
      })
      .finally(() => {
        setSyncing(false);
      });
  }, [accountsQuery, feeds.length, recentTxnsQuery, summaryQuery, syncing]);

  useEffect(() => {
    if (effectiveHasFeeds !== true) return;
    if (feeds.length === 0) return;
    const timeoutId = setTimeout(() => scheduleOpenSync(feeds), 600);
    return () => clearTimeout(timeoutId);
    // Mount / first linked: deferred silent background sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveHasFeeds]);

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
  const bottomPad = 32 + HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE;

  const accountsOfflineEmpty =
    offline &&
    !accountsQuery.data &&
    !summary &&
    effectiveHasFeeds === null &&
    !accountsQuery.isFetching;

  if (accountsOfflineEmpty) {
    const offlineBody = (
      <View style={{ gap: 12, paddingTop: 8 }}>
        <OfflineBanner compact className="px-0" />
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
          setHasFeeds(true);
          void accountsQuery.refetch().then((result) => {
            const nextFeeds = result.data?.feeds ?? [];
            if (nextFeeds.length > 0) {
              setFreshness(freshnessFromFeeds(nextFeeds));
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
          {effectiveHasFeeds ? (
            <FinancesSyncBar
              freshness={freshness}
              syncing={syncing}
              onSyncNow={handleManualSync}
              onManageBanks={() => router.push("/settings/money" as never)}
            />
          ) : null}
          {summary ? (
            <>
              <FinancesBentoGrid
                summary={summary}
                accounts={accounts}
                onOpenSpending={() =>
                  router.push("/more/finances/spend" as never)
                }
                onOpenAccounts={() =>
                  router.push("/more/finances/accounts" as never)
                }
                onOpenInbox={() =>
                  router.push(
                    "/more/finances/transactions?inboxOnly=1" as never,
                  )
                }
                onOpenPlan={() => router.push("/more/finances/bills" as never)}
              />

              <NeedsAttentionCard
                needsReconnectCount={freshness?.needsReconnectCount ?? 0}
                inboxSpent={summary.inboxSpent ?? 0}
                inboxSpentLabel={summary.inboxSpentLabel}
                reconcileAccountCount={reconcileAccountCount}
                onOpenBanks={() =>
                  router.push("/settings/money/bank-feeds" as never)
                }
                onOpenInbox={() =>
                  router.push(
                    "/more/finances/transactions?inboxOnly=1" as never,
                  )
                }
                onOpenReconcile={() =>
                  router.push("/more/finances/reconcile" as never)
                }
              />

              <RecentTransactionsCard
                transactions={recentTransactions}
                loading={recentTxnsQuery.isPending}
                onSeeAll={() =>
                  router.push("/more/finances/transactions" as never)
                }
              />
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
