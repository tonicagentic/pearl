import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react-native";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { FinancesIncomePanel } from "@/components/finances/finances-income-panel";
import { FinancesOnboarding } from "@/components/finances/finances-onboarding";
import {
  FinancesBentoGrid,
  FinancesOverviewSkeleton,
  SpendBreakdownCard,
} from "@/components/finances/finances-overview-cards";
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
import {
  HOME_TAB_BAR_FADE,
  HOME_TAB_BAR_ROW,
} from "@/components/home/home-tab-bar";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import {
  fetchFinanceAccounts,
  fetchMonthSpendSummary,
  runFinanceClassify,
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

function freshnessFromFeeds(feeds: BankFeed[]): PlaidFeedsFreshness {
  return buildPlaidFeedsFreshness(feeds);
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
  const [hasFeeds, setHasFeeds] = useState<boolean | null>(null);
  const [freshness, setFreshness] = useState<PlaidFeedsFreshness | null>(null);
  const [classifyingInbox, setClassifyingInbox] = useState(false);
  const appliedDeepLink = useRef(false);
  const openSyncAtRef = useRef(0);
  const backgroundColor = useCSSVariable("--color-background") as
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
    staleTime: FINANCES_STALE_MS,
  });
  const spendAccounts = accountsQuery.data?.accounts ?? [];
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

  // Run spend summary in parallel with accounts on open so there is no
  // sequential network waterfall blocking initial render.
  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(year, month, spendAccountId || undefined),
    queryFn: () =>
      fetchMonthSpendSummary({
        year,
        month,
        accountId: spendAccountId || undefined,
      }),
    placeholderData: keepPreviousData,
    staleTime: FINANCES_STALE_MS,
    enabled: tab === "spend" && effectiveHasFeeds !== false,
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
        })
        .catch(() => {
          // Silent catch-up — keep cached figures visible.
        });
    },
    [accountsQuery, summaryQuery],
  );

  useEffect(() => {
    if (effectiveHasFeeds !== true) return;
    if (feeds.length === 0) return;
    const timeoutId = setTimeout(() => scheduleOpenSync(feeds), 600);
    return () => clearTimeout(timeoutId);
    // Mount / first linked: deferred silent background sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveHasFeeds]);

  const summary = summaryQuery.data;
  const showSummaryOfflineEmpty =
    offline && summary === undefined && !summaryQuery.isFetching;
  const loading = summaryQuery.isPending && summary === undefined;
  const showError =
    showQueryErrorBanner(offline, summaryQuery.error) && !summary;

  const needsReconnect = (freshness?.needsReconnectCount ?? 0) > 0;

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

  const runClassify = () => {
    setClassifyingInbox(true);
    void runFinanceClassify()
      .then(() => summaryQuery.refetch())
      .catch(() => undefined)
      .finally(() => setClassifyingInbox(false));
  };

  const onTabChange = (nextTab: FinancesTab) => {
    if (nextTab === "accounts") {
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
    setTab(nextTab);
  };

  const subnav = <FinancesSubnav tab={tab} onTabChange={onTabChange} />;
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

  if (tab === "accounts") {
    return (
      <View
        style={{
          flex: scrollable ? 1 : undefined,
          backgroundColor: scrollable ? backgroundColor : undefined,
        }}
      >
        <View style={{ paddingHorizontal: horizontalPad, paddingTop: 8 }}>
          <OfflineBanner compact className="px-0" />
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
      <OfflineBanner compact className="px-0" />
      {subnav}

      {tab === "spend" ? (
        <View style={{ gap: 16 }}>
          {/* Compact month switcher */}
          <View className="flex-row items-center justify-between gap-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              onPress={() => {
                setYear(prev.year);
                setMonth(prev.month);
              }}
              hitSlop={8}
              className="border-border/50 bg-card size-9 items-center justify-center rounded-full border active:opacity-70"
            >
              <Icon as={ChevronLeftIcon} className="text-foreground size-4" />
            </Pressable>

            <Text variant="label" weight="semibold" className="text-[16px]">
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
              className="border-border/50 bg-card size-9 items-center justify-center rounded-full border active:opacity-70"
              style={{ opacity: nextDisabled ? 0.35 : 1 }}
            >
              <Icon as={ChevronRightIcon} className="text-foreground size-4" />
            </Pressable>
          </View>

          {needsReconnect ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/settings/money/bank-feeds" as never)}
              className="flex-row items-center justify-between rounded-2xl bg-amber-500/12 px-3.5 py-2.5 active:opacity-80"
            >
              <Text
                variant="caption"
                weight="medium"
                className="text-amber-700 dark:text-amber-300"
              >
                A bank connection needs reconnection
              </Text>
              <Icon
                as={ChevronRightIcon}
                className="size-3.5 text-amber-700 dark:text-amber-300"
              />
            </Pressable>
          ) : null}

          {spendAccounts.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingRight: 8 }}
            >
              <Pressable
                onPress={() => setSpendAccountId("")}
                className={`rounded-full px-3.5 py-2 active:opacity-80 ${
                  !spendAccountId
                    ? "bg-foreground"
                    : "border-border/50 bg-card border"
                }`}
              >
                <Text
                  variant="caption"
                  weight="medium"
                  className={
                    !spendAccountId ? "text-background" : "text-foreground"
                  }
                >
                  All accounts
                </Text>
              </Pressable>
              {spendAccounts.map((a) => {
                const selected = spendAccountId === a.id;
                return (
                  <Pressable
                    key={a.id}
                    onPress={() => setSpendAccountId(a.id)}
                    className={`rounded-full px-3.5 py-2 active:opacity-80 ${
                      selected
                        ? "bg-foreground"
                        : "border-border/50 bg-card border"
                    }`}
                  >
                    <Text
                      variant="caption"
                      weight="medium"
                      className={
                        selected ? "text-background" : "text-foreground"
                      }
                    >
                      {a.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {summary ? (
            <View style={{ gap: 16 }}>
              <FinancesBentoGrid
                summary={summary}
                accounts={spendAccounts}
                onOpenSpending={() => openTransactions({})}
                onOpenAccounts={() => onTabChange("accounts")}
                onOpenInbox={openInboxReview}
                onOpenPlan={() => setTab("plan")}
              />

              {(summary.inboxSpent ?? 0) > 0.0001 ? (
                <View className="border-border/50 bg-card gap-3 rounded-[20px] border p-4">
                  <Text variant="secondary" tone="muted">
                    <Text weight="semibold" tone="default">
                      {summary.inboxSpentLabel ?? "Inbox"}
                    </Text>{" "}
                    still needs a category and is not in the spend total above.
                  </Text>
                  <View className="flex-row flex-wrap items-center gap-3">
                    <Pressable
                      onPress={openInboxReview}
                      accessibilityRole="button"
                      className="bg-foreground rounded-full px-3.5 py-2 active:opacity-80"
                    >
                      <Text
                        variant="caption"
                        weight="semibold"
                        className="text-background"
                      >
                        Review inbox
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={runClassify}
                      disabled={classifyingInbox}
                      accessibilityRole="button"
                      hitSlop={4}
                      style={{ opacity: classifyingInbox ? 0.5 : 1 }}
                    >
                      <Text variant="caption" weight="medium" tone="muted">
                        {classifyingInbox ? "Classifying…" : "Auto-categorize"}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              <SpendBreakdownCard summary={summary} />
              <SpendCategoryList summary={summary} />
              <SpendBillsSection
                summary={summary}
                onChanged={() => void summaryQuery.refetch()}
              />
            </View>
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
