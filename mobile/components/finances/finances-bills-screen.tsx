import { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { useCSSVariable } from "uniwind";

import { FINANCE_GUTTER } from "@/components/finances/finance-ui";
import { FinancesPlanPanel } from "@/components/finances/finances-plan-panel";
import { SpendBillsSection } from "@/components/finances/spend-bills-section";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { RetryBanner } from "@/components/ui/retry-banner";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { useNetworkStatus } from "@/src/network-status";
import { fetchMonthSpendSummary } from "@/src/finances-client";
import { queryKeys } from "@/src/query-client";

const FINANCES_STALE_MS = 30_000;

/** Recurring bills, upcoming payments, and suggested bills. */
export function FinancesBillsScreen() {
  const { offline } = useNetworkStatus();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const [{ year, month }] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  });
  const backgroundColor = useCSSVariable("--color-background") as string | undefined;

  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(year, month, undefined),
    queryFn: () => fetchMonthSpendSummary({ year, month }),
    enabled: !offline,
    staleTime: FINANCES_STALE_MS,
  });

  return (
    <ScreenChrome title="Bills" leading="back">
      <ScrollView
        style={{ flex: 1, backgroundColor }}
        contentContainerStyle={{
          paddingHorizontal: FINANCE_GUTTER,
          paddingTop: 8,
          paddingBottom: hubListContentBottom({ withFab: false }),
          gap: 24,
        }}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => {
          setRefreshing(true);
          void invalidateFinanceQueries(queryClient).finally(() => setRefreshing(false));
        }} />}
      >
        <OfflineBanner compact className="px-0" />
        {summaryQuery.isError && !offline ? (
          <RetryBanner message="Couldn’t refresh bills." onPress={() => void summaryQuery.refetch()} />
        ) : null}
        {summaryQuery.data ? (
          <SpendBillsSection
            summary={summaryQuery.data}
            onChanged={() => void invalidateFinanceQueries(queryClient)}
          />
        ) : offline ? <ErrorState variant="offline" compact /> : summaryQuery.isPending ? <ActivityIndicator /> : null}

        <FinancesPlanPanel year={year} month={month} categories={summaryQuery.data?.billCategoryOptions} />
      </ScrollView>
    </ScreenChrome>
  );
}
