import { useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ListFilterIcon,
  XIcon,
} from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import {
  FinancesOverviewSkeleton,
  SpendBreakdownCard,
} from "@/components/finances/finances-overview-cards";
import { SpendCategoryList } from "@/components/finances/spend-category-list";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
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

const FINANCES_STALE_MS = 5 * 60_000;

function paramOne(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function currentYearMonth(d = new Date()) {
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function shiftMonth(year: number, month: number, delta: number) {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function monthRange(year: number, month: number): { from: string; to: string } {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const endDate = new Date(year, month, 0).getDate();
  const end = `${year}-${String(month).padStart(2, "0")}-${String(endDate).padStart(2, "0")}`;
  return { from: start, to: end };
}

function monthTitle(year: number, month: number) {
  return new Date(year, month - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}

/** Focused Spending drill-down with month stepper and top-right account filter menu. */
export function FinancesSpendScreen() {
  const openFinance = useFinancePush();
  const params = useLocalSearchParams<{
    year?: string | string[];
    month?: string | string[];
    accountId?: string | string[];
  }>();
  const now = useMemo(() => currentYearMonth(), []);
  const initialYear = Number(paramOne(params.year)) || now.year;
  const initialMonth = Number(paramOne(params.month)) || now.month;
  const initialAccount = paramOne(params.accountId) ?? "";

  const [ym, setYm] = useState({ year: initialYear, month: initialMonth });
  const [accountId, setAccountId] = useState(initialAccount);
  const { offline } = useNetworkStatus();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const accountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: FINANCES_STALE_MS,
  });

  // Only include spending accounts (checking/bank & credit cards) unless another
  // account was explicitly selected via deep link.
  const spendingAccounts = useMemo(() => {
    const all = accountsQuery.data?.accounts ?? [];
    return all.filter(
      (a) =>
        a.type === "bank" ||
        a.type === "credit" ||
        (accountId && a.id === accountId),
    );
  }, [accountsQuery.data?.accounts, accountId]);

  const selectedAccount = useMemo(
    () => spendingAccounts.find((a) => a.id === accountId) ?? null,
    [accountId, spendingAccounts],
  );

  const actions = useMemo<readonly ScreenChromeAction[]>(() => {
    if (spendingAccounts.length <= 1) return [];
    const items = [
      {
        label: "All spending",
        isOn: !accountId,
        onPress: () => setAccountId(""),
      },
      ...spendingAccounts.map((acc) => ({
        label: acc.name,
        isOn: accountId === acc.id,
        onPress: () => setAccountId(acc.id),
      })),
    ];
    return [
      {
        type: "menu",
        label: "Filter by account",
        systemImage: accountId
          ? "line.3.horizontal.decrease.circle.fill"
          : "line.3.horizontal.decrease",
        icon: ListFilterIcon,
        onPress: () => {
          Alert.alert("Filter by account", undefined, [
            ...items.map((item) => ({
              text: item.isOn ? `✓ ${item.label}` : item.label,
              onPress: item.onPress,
            })),
            { text: "Cancel", style: "cancel" },
          ]);
        },
        items,
      },
    ];
  }, [accountId, spendingAccounts]);

  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(
      ym.year,
      ym.month,
      accountId || undefined,
    ),
    queryFn: () =>
      fetchMonthSpendSummary({
        year: ym.year,
        month: ym.month,
        accountId: accountId || undefined,
      }),
    staleTime: FINANCES_STALE_MS,
  });

  const summary = summaryQuery.data;
  const loading = summaryQuery.isPending && !summary;
  const showOfflineEmpty = offline && !summary && !summaryQuery.isFetching;
  const showError = showQueryErrorBanner(offline, summaryQuery.error) && !summary;

  const openMonthTransactions = () => {
    const { from, to } = monthRange(ym.year, ym.month);
    const qs = new URLSearchParams({ from, to });
    if (accountId) qs.set("accountId", accountId);
    openFinance(`/finances/transactions?${qs.toString()}`);
  };

  return (
    <ScreenChrome title="Spending" leading="back" actions={actions}>
      <ScrollView
        style={{ flex: 1, backgroundColor }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: hubListContentBottom({ withFab: false }),
          gap: 16,
        }}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      >
        <OfflineBanner compact className="px-0" />

        {/* Single-row month stepper */}
        <View className="flex-row items-center justify-between">
          <IconButton
            icon={ChevronLeftIcon}
            label="Previous month"
            onPress={() => setYm((cur) => shiftMonth(cur.year, cur.month, -1))}
            size="sm"
          />
          <Text variant="label" weight="semibold" className="text-[16px]">
            {monthTitle(ym.year, ym.month)}
          </Text>
          <IconButton
            icon={ChevronRightIcon}
            label="Next month"
            onPress={() => setYm((cur) => shiftMonth(cur.year, cur.month, 1))}
            size="sm"
          />
        </View>

        {/* Compact removable chip only when filtered to a specific account */}
        {selectedAccount ? (
          <View className="flex-row items-center justify-center">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Clear ${selectedAccount.name} filter`}
              hitSlop={8}
              onPress={() => setAccountId("")}
              className="bg-muted flex-row items-center gap-1.5 rounded-full px-3 py-1.5 active:opacity-70"
            >
              <Text
                variant="caption"
                weight="medium"
                numberOfLines={1}
                className="max-w-[240px]"
              >
                {selectedAccount.name}
              </Text>
              <Icon as={XIcon} className="text-muted-foreground size-3.5" />
            </Pressable>
          </View>
        ) : null}

        {summary ? (
          <View className="gap-5">
            <SpendBreakdownCard summary={summary} accountId={accountId} />
            <SpendCategoryList summary={summary} accountId={accountId} />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View transactions for this month"
              onPress={openMonthTransactions}
              className="border-border/60 bg-card flex-row items-center justify-between rounded-[20px] border px-4 py-3.5 active:opacity-80"
            >
              <View className="flex-row items-center gap-2.5">
                <Icon
                  as={ListFilterIcon}
                  className="text-muted-foreground size-4"
                />
                <Text variant="body" weight="medium" className="text-[15px]">
                  View transactions
                </Text>
              </View>
              <Icon
                as={ChevronRightIcon}
                className="text-muted-foreground/60 size-4"
              />
            </Pressable>
          </View>
        ) : showOfflineEmpty ? (
          <ErrorState variant="offline" compact />
        ) : loading ? (
          <FinancesOverviewSkeleton />
        ) : showError ? (
          <RetryBanner
            message={queryErrorMessage(
              summaryQuery.error,
              "Failed to load spending.",
            )}
            onPress={() => void summaryQuery.refetch()}
          />
        ) : (
          <FinancesOverviewSkeleton />
        )}
      </ScrollView>
    </ScreenChrome>
  );
}
