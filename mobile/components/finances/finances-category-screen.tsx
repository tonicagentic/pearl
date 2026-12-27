import { useMemo } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { FINANCE_GUTTER, FinanceCard, FinanceHeadline, money } from "@/components/finances/finance-ui";
import { FINANCES_UNCATEGORIZED_ID } from "@/components/finances/finance-navigation";
import { FinancesTransactionList } from "@/components/finances/finances-transaction-list";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { RetryBanner } from "@/components/ui/retry-banner";
import { useNetworkStatus } from "@/src/network-status";
import { fetchMonthSpendSummary } from "@/src/finances-client";
import { queryKeys } from "@/src/query-client";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function monthLabel(year: number, month: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(new Date(year, month - 1, 1));
}

function percentLabel(amount: number, total: number) {
  if (amount < 0) return "Net refund";
  if (total <= 0) return null;
  return `${Math.round((amount / total) * 100)}% of spending`;
}

/** Category hub: month total, share of spend, then filtered transactions. */
export function FinancesCategoryScreen({
  categoryRouteId,
}: {
  readonly categoryRouteId: string;
}) {
  const { offline } = useNetworkStatus();
  const params = useLocalSearchParams<{
    accountId?: string;
    entityId?: string;
    year?: string;
    month?: string;
  }>();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const headerHeight = useStableHeaderHeight();

  const now = new Date();
  const year = Number(firstParam(params.year)) || now.getFullYear();
  const accountId = firstParam(params.accountId);
  const entityId = firstParam(params.entityId);
  const month = Number(firstParam(params.month)) || now.getMonth() + 1;
  const isUncategorized = categoryRouteId === FINANCES_UNCATEGORIZED_ID;
  const categoryId = isUncategorized ? null : categoryRouteId;

  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(year, month, accountId, entityId),
    queryFn: () => fetchMonthSpendSummary({ year, month, accountId, entityId }),
    staleTime: 60_000,
  });

  const summary = summaryQuery.data;
  const category = useMemo(() => {
    if (!summary) return null;
    if (isUncategorized) {
      return {
        categoryId: null,
        groupId: null,
        name: "Uncategorized",
        groupName: "",
        amount: summary.inboxSpent ?? 0,
      };
    }
    return (
      summary.categories.find((c) => c.categoryId === categoryId) ?? null
    );
  }, [categoryId, isUncategorized, summary]);

  const shareLabel =
    summary && category
      ? isUncategorized
        ? "Choose a category for these transactions"
        : percentLabel(category.amount, summary.totalSpent)
      : null;

  const filters = useMemo(() => {
    return {
      accountId,
      entityId,
      spendOnly: "1" as const,
      from: summary?.from.slice(0, 10),
      to: summary?.to.slice(0, 10),
      year: String(year),
      month: String(month),
      ...(categoryId
        ? { categoryId }
        : { inboxOnly: "1" as const }),
    };
  }, [accountId, entityId, categoryId, month, summary, year]);

  const title = category?.name ?? (isUncategorized ? "Uncategorized" : "Category");

  const header = (
    <View className="gap-2 pt-2">
      {!offline && summaryQuery.isError ? (
        <RetryBanner message="Couldn’t refresh spending." onPress={() => void summaryQuery.refetch()} />
      ) : null}
      <FinanceCard>
        <FinanceHeadline label={monthLabel(year, month)} value={money(category?.amount ?? 0)}
          detail={[category?.groupName, shareLabel].filter(Boolean).join(" · ") || null} />
      </FinanceCard>
    </View>
  );

  if (!summary) {
    return (
      <ScreenChrome title={title} leading="back">
        <View
          style={{
            flex: 1,
            paddingHorizontal: FINANCE_GUTTER,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor,
          }}
        >
          {offline ? (
            <ErrorState variant="offline" compact />
          ) : summaryQuery.isError ? (
            <RetryBanner message="Couldn’t load spending." onPress={() => void summaryQuery.refetch()} />
          ) : (
            <ActivityIndicator />
          )}
        </View>
      </ScreenChrome>
    );
  }

  return (
    <ScreenChrome title={title} leading="back">
      <View style={{ flex: 1, backgroundColor, paddingTop: headerHeight }}>
        <FinancesTransactionList
          filters={filters}
          ListHeaderComponent={header}
        />
      </View>
    </ScreenChrome>
  );
}
