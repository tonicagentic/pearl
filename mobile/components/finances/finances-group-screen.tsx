import { useMemo } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { financesCategoryHref, useFinancePush } from "@/components/finances/finance-navigation";
import {
  FINANCE_GUTTER, FinanceCard, FinanceEmpty, FinanceHeadline, FinanceRow, FinanceSection, money,
} from "@/components/finances/finance-ui";
import { spendShare } from "@/components/finances/spend-category-list";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { ErrorState } from "@/components/ui/error-state";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { useNetworkStatus } from "@/src/network-status";
import { fetchMonthSpendSummary } from "@/src/finances-client";
import { queryKeys } from "@/src/query-client";

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function monthLabel(year: number, month: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(new Date(year, month - 1, 1));
}

/** Group index: categories in a spend group for the selected month. */
export function FinancesGroupScreen() {
  const openFinance = useFinancePush();
  const { offline } = useNetworkStatus();
  const params = useLocalSearchParams<{
    accountId?: string;
    entityId?: string;
    year?: string;
    month?: string;
    groupId?: string;
    groupName?: string;
  }>();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const now = new Date();
  const year = Number(firstParam(params.year)) || now.getFullYear();
  const month = Number(firstParam(params.month)) || now.getMonth() + 1;
  const groupId = firstParam(params.groupId) ?? null;
  const accountId = firstParam(params.accountId);
  const entityId = firstParam(params.entityId);
  const groupNameParam = firstParam(params.groupName) ?? null;

  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(year, month, accountId, entityId),
    queryFn: () => fetchMonthSpendSummary({ year, month, accountId, entityId }),
    staleTime: 60_000,
  });

  const summary = summaryQuery.data;

  const group = useMemo(() => {
    if (!summary) return null;
    if (groupId) {
      return summary.groups.find((g) => g.groupId === groupId) ?? null;
    }
    if (groupNameParam) {
      return summary.groups.find((g) => g.name === groupNameParam) ?? null;
    }
    return null;
  }, [groupId, groupNameParam, summary]);

  const categories = useMemo(() => {
    if (!summary) return [];
    return summary.categories
      .filter((c) => {
        if (groupId) return c.groupId === groupId;
        if (groupNameParam) return c.groupName === groupNameParam;
        return false;
      })
      .sort((a, b) => b.amount - a.amount);
  }, [groupId, groupNameParam, summary]);

  const title = group?.name ?? groupNameParam ?? "Group";

  return (
    <ScreenChrome title={title} leading="back">
      <ScrollView
        style={{ flex: 1, backgroundColor }}
        contentContainerStyle={{ paddingHorizontal: FINANCE_GUTTER, paddingTop: 8, gap: 24,
          paddingBottom: hubListContentBottom({ withFab: false }) }}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      >
        <OfflineBanner compact className="px-0" />
        {summary && !offline && summaryQuery.isError ? (
          <RetryBanner message="Couldn’t refresh categories." onPress={() => void summaryQuery.refetch()} />
        ) : null}
        {summary && group ? (
          <FinanceCard>
            <FinanceHeadline label={monthLabel(year, month)} value={money(group.amount)}
              detail={group.amount < 0 ? "Net refund" : summary.totalSpent > 0
                ? `${spendShare(group.amount, summary.totalSpent)} of spending` : null} />
          </FinanceCard>
        ) : null}

        {!summary && offline ? (
          <ErrorState variant="offline" compact />
        ) : !summary && summaryQuery.isError ? (
          <RetryBanner message="Couldn’t load categories." onPress={() => void summaryQuery.refetch()} />
        ) : summaryQuery.isPending && !summary ? (
          <View style={{ paddingVertical: 40, alignItems: "center" }}>
            <ActivityIndicator />
          </View>
        ) : categories.length === 0 ? (
          <FinanceCard flush><FinanceEmpty title="No spending in this group" detail={monthLabel(year, month)} /></FinanceCard>
        ) : (
          <FinanceSection title="Categories">
            <FinanceCard flush>
              {categories.map((cat, index) => (
                <FinanceRow key={cat.categoryId ?? `uncat:${cat.name}`} divider={index > 0} title={cat.name}
                  value={money(cat.amount)} valueDetail={group ? spendShare(cat.amount, group.amount) : null}
                  accessibilityLabel={`${cat.name}, ${money(cat.amount)}`}
                  onPress={() => openFinance(financesCategoryHref({ categoryId: cat.categoryId, year, month }), accountId, entityId)} />
              ))}
            </FinanceCard>
          </FinanceSection>
        )}
      </ScrollView>
    </ScreenChrome>
  );
}
