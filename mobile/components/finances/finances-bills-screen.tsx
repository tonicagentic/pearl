import { useMemo } from "react";
import { ScrollView, View } from "react-native";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { FinancesPlanPanel } from "@/components/finances/finances-plan-panel";
import { SpendBillsSection } from "@/components/finances/spend-bills-section";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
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
  const now = useMemo(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }, []);
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(now.year, now.month, undefined),
    queryFn: () =>
      fetchMonthSpendSummary({
        year: now.year,
        month: now.month,
      }),
    placeholderData: keepPreviousData,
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

        {summaryQuery.isError && !offline ? (
          <RetryBanner message="Couldn’t refresh bills." onPress={() => void summaryQuery.refetch()} />
        ) : null}
        {summaryQuery.data ? (
          <SpendBillsSection
            summary={summaryQuery.data}
            onChanged={() => void summaryQuery.refetch()}
          />
        ) : null}

        <View className="gap-2">
          <FinancesPlanPanel />
        </View>
      </ScrollView>
    </ScreenChrome>
  );
}
