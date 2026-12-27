import { useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { ListFilterIcon, ReceiptIcon, XIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import {
  FINANCE_GUTTER, FinanceCard, FinanceHeadline, FinanceIcon, FinanceRow, FinanceSection, PeriodStepper, money,
} from "@/components/finances/finance-ui";
import { FinancesOverviewSkeleton } from "@/components/finances/finances-overview-cards";
import { SpendCategoryList } from "@/components/finances/spend-category-list";
import { financesCategoryHref, useFinancePush } from "@/components/finances/finance-navigation";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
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
} from "@/src/query-client";

const FINANCES_STALE_MS = 30_000;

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
    entityId?: string | string[];
  }>();
  const now = useMemo(() => currentYearMonth(), []);
  const initialYear = Number(paramOne(params.year)) || now.year;
  const initialMonth = Number(paramOne(params.month)) || now.month;
  const initialAccount = paramOne(params.accountId) ?? "";
  const entityId = paramOne(params.entityId);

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

  const spendingAccounts = useMemo(() => {
    const all = accountsQuery.data?.accounts ?? [];
    const archived = accountsQuery.data?.archivedAccounts ?? [];
    return [
      ...all,
      ...archived.map((a) => ({ ...a, name: `${a.name} (archived)` })),
    ].filter((a) => (!a.currency || a.currency === "USD") && (!entityId || a.entityId === entityId));
  }, [accountsQuery.data, entityId]);

  const selectedAccount = useMemo(
    () => spendingAccounts.find((a) => a.id === accountId) ?? null,
    [accountId, spendingAccounts],
  );

  const actions = useMemo<readonly ScreenChromeAction[]>(() => {
    if (!spendingAccounts.length && !accountId) return [];
    const items = [
      {
        label: entityId ? "All accounts for this entity" : "All accounts",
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
  }, [accountId, entityId, spendingAccounts]);

  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(
      ym.year,
      ym.month,
      accountId || undefined,
      entityId,
    ),
    queryFn: () =>
      fetchMonthSpendSummary({
        year: ym.year,
        month: ym.month,
        accountId: accountId || undefined,
        entityId,
      }),
    staleTime: FINANCES_STALE_MS,
  });

  const summary = summaryQuery.data;
  const loading = summaryQuery.isPending && !summary;
  const showOfflineEmpty = offline && !summary && !summaryQuery.isFetching;
  const showError = !offline && summaryQuery.isError;

  const openMonthTransactions = () => {
    if (!summary) return;
    const qs = new URLSearchParams({
      from: summary.from.slice(0, 10),
      to: summary.to.slice(0, 10),
      year: String(summary.year),
      month: String(summary.month),
      spendOnly: "1",
    });
    openFinance(`/finances/transactions?${qs.toString()}`, accountId, entityId);
  };

  return (
    <ScreenChrome title="Spending" leading="back" actions={actions}>
      <ScrollView
        style={{ flex: 1, backgroundColor }}
        contentContainerStyle={{
          paddingHorizontal: FINANCE_GUTTER,
          paddingTop: 8,
          paddingBottom: hubListContentBottom({ withFab: false }),
          gap: 16,
        }}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      >
        <OfflineBanner compact className="px-0" />

        <PeriodStepper label={monthTitle(ym.year, ym.month)}
          onPrevious={() => setYm((cur) => shiftMonth(cur.year, cur.month, -1))}
          onNext={() => setYm((cur) => shiftMonth(cur.year, cur.month, 1))} />

        {entityId ? (
          <Text variant="caption" tone="muted">{spendingAccounts[0]?.entityName ?? "Filtered entity"}</Text>
        ) : null}
        {accountId ? (
          <View className="flex-row items-center justify-center">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Clear ${selectedAccount?.name ?? "account"} filter`}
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
                {selectedAccount?.name ?? "Filtered account"}
              </Text>
              <Icon as={XIcon} className="text-muted-foreground size-3.5" />
            </Pressable>
          </View>
        ) : null}

        {!offline && accountsQuery.isError ? (
          <RetryBanner message="Couldn’t load account filters." onPress={() => void accountsQuery.refetch()} />
        ) : null}
        {summary ? (
          <View className="gap-6">
            {showError ? (
              <RetryBanner message="Couldn’t refresh spending." onPress={() => void summaryQuery.refetch()} />
            ) : null}
            <FinanceCard>
              <FinanceHeadline label="Total spent" value={money(summary.totalSpent)}
                detail="Excludes transfers, taxes, and uncategorized transactions." />
            </FinanceCard>
            {summary.inboxSpent ? (
              <FinanceCard flush>
                <FinanceRow title="Uncategorized" subtitle="Choose categories to include this spending"
                  value={money(summary.inboxSpent)}
                  onPress={() => openFinance(financesCategoryHref({ ...ym, categoryId: null }), accountId, entityId)} />
              </FinanceCard>
            ) : null}
            <FinanceSection title="Breakdown">
              <SpendCategoryList summary={summary} accountId={accountId} entityId={entityId} />
            </FinanceSection>
            <FinanceCard flush>
              <FinanceRow title="View all spending" leading={<FinanceIcon icon={ReceiptIcon} />}
                accessibilityLabel="View spending transactions" onPress={openMonthTransactions} />
            </FinanceCard>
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
