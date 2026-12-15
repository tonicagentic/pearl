import { useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { FinancesPlanPanel } from "@/components/finances/finances-plan-panel";
import { SpendBillsSection } from "@/components/finances/spend-bills-section";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";
import { IconButton } from "@/components/ui/icon-button";
import { Text } from "@/components/ui/text";
import { ErrorState } from "@/components/ui/error-state";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { RetryBanner } from "@/components/ui/retry-banner";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { useNetworkStatus } from "@/src/network-status";
import { fetchMonthSpendSummary } from "@/src/finances-client";
import { queryKeys } from "@/src/query-client";

const FINANCES_STALE_MS = 5 * 60_000;

/** Dedicated Bills & Plan drill-down screen (recurring bills + 30/90d cash plan). */
export function FinancesBillsScreen() {
  const { offline } = useNetworkStatus();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ year?: string; month?: string }>();
  const [{ year, month }, setPeriod] = useState(() => {
    const d = new Date();
    const y = Number(params.year);
    const m = Number(params.month);
    return {
      year: Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : d.getFullYear(),
      month: Number.isInteger(m) && m >= 1 && m <= 12 ? m : d.getMonth() + 1,
    };
  });
  const shiftMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    setPeriod({ year: d.getFullYear(), month: d.getMonth() + 1 });
  };
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(year, month, undefined),
    queryFn: () => fetchMonthSpendSummary({ year, month }),
    enabled: !offline,
    staleTime: FINANCES_STALE_MS,
  });

  return (
    <ScreenChrome title="Bills & Plan" leading="back">
      <ScrollView
        style={{ flex: 1, backgroundColor }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: hubListContentBottom({ withFab: false }),
          gap: 20,
        }}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      >
        <OfflineBanner compact className="px-0" />
        <View className="flex-row items-center justify-between">
          <IconButton label="Previous month" icon={ChevronLeftIcon} size="sm" onPress={() => shiftMonth(-1)} />
          <Text variant="label" weight="semibold">
            {new Date(year, month - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
          </Text>
          <IconButton label="Next month" icon={ChevronRightIcon} size="sm" onPress={() => shiftMonth(1)} />
        </View>
        <Text variant="caption" tone="muted">
          Posted USD payments and spending across all accounts. Upcoming dates and goals are current.
        </Text>

        {summaryQuery.isError && !offline ? (
          <RetryBanner message="Couldn’t refresh bills." onPress={() => void summaryQuery.refetch()} />
        ) : null}
        {summaryQuery.data ? (
          <SpendBillsSection
            summary={summaryQuery.data}
            onChanged={() => void invalidateFinanceQueries(queryClient)}
          />
        ) : offline ? <ErrorState variant="offline" compact /> : summaryQuery.isPending ? <ActivityIndicator /> : null}

        <View className="gap-2">
          <FinancesPlanPanel year={year} month={month} />
        </View>
      </ScrollView>
    </ScreenChrome>
  );
}
