import { useMemo } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { ErrorState } from "@/components/ui/error-state";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { formatReportMoney as moneyLabel } from "@/lib/finance/report-policy";
import { RetryBanner } from "@/components/ui/retry-banner";
import { useNetworkStatus } from "@/src/network-status";
import { Text } from "@/components/ui/text";
import { fetchMonthSpendSummary } from "@/src/finances-client";
import { financesCategoryHref } from "@/src/spend-sankey";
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
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedBg = useCSSVariable("--color-muted") as string | undefined;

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
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: hubListContentBottom({ withFab: false }) }}
        contentInsetAdjustmentBehavior="automatic"
      >
        <OfflineBanner compact className="px-0" />
        {summary && !offline && summaryQuery.isError ? (
          <RetryBanner message="Couldn’t refresh categories." onPress={() => void summaryQuery.refetch()} />
        ) : null}
        <Text variant="secondary" tone="muted" className="mb-1 mt-2">
          {monthLabel(year, month)} · posted USD only
        </Text>
        {group ? (
          <Text variant="title" weight="semibold" className="mb-4">
            {moneyLabel(group.amount)}
          </Text>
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
          <Text variant="body" tone="muted" className="py-8">
            No categories in this group for the month.
          </Text>
        ) : (
          <View
            style={{
              overflow: "hidden",
              borderRadius: 16,
                backgroundColor: mutedBg,
            }}
          >
            {categories.map((cat, index) => (
              <View key={cat.categoryId ?? `uncat:${cat.name}`}>
                {index > 0 ? (
                  <View
                    style={{
                      marginHorizontal: 16,
                      height: 1,
                      backgroundColor: borderColor,
                    }}
                  />
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${cat.name}, ${moneyLabel(cat.amount)}`}
                  onPress={() =>
                    openFinance(
                      financesCategoryHref({
                        categoryId: cat.categoryId,
                        year,
                        month,
                      }), accountId, entityId,
                    )
                  }
                  style={{
                    minHeight: 52,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                  }}
                >
                  <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
                    {cat.name}
                  </Text>
                  <Text variant="label" weight="medium" className="tabular-nums">
                    {moneyLabel(cat.amount)}
                  </Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </ScreenChrome>
  );
}
