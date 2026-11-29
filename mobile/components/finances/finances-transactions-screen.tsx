import { useMemo } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { FinancesSubnav } from "@/components/finances/finances-subnav";
import { FinancesTransactionList } from "@/components/finances/finances-transaction-list";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { fetchFinanceCategories } from "@/src/finances-client";

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Finances filtered transaction list with categorize / clear. */
export function FinancesTransactionsScreen() {
  const params = useLocalSearchParams<{
    from?: string;
    to?: string;
    year?: string;
    month?: string;
    categoryId?: string;
    groupId?: string;
    groupName?: string;
    accountId?: string;
    inboxOnly?: string;
    q?: string;
  }>();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const categoriesQuery = useQuery({
    queryKey: ["finances-categories"],
    queryFn: fetchFinanceCategories,
    staleTime: 60_000,
  });

  const filters = useMemo(
    () => ({
      from: firstParam(params.from),
      to: firstParam(params.to),
      year: firstParam(params.year),
      month: firstParam(params.month),
      categoryId: firstParam(params.categoryId),
      groupId: firstParam(params.groupId),
      groupName: firstParam(params.groupName),
      accountId: firstParam(params.accountId),
      inboxOnly: firstParam(params.inboxOnly),
      q: firstParam(params.q),
    }),
    [params],
  );

  const title = useMemo(() => {
    if (filters.groupName) return filters.groupName;
    if (filters.groupId) {
      const group = (categoriesQuery.data?.groups ?? []).find(
        (g) => g.id === filters.groupId,
      );
      return group?.name ?? "Group";
    }
    if (filters.categoryId) {
      const cat = (categoriesQuery.data?.groups ?? [])
        .flatMap((g) => g.categories)
        .find((c) => c.id === filters.categoryId);
      return cat?.name ?? "Category";
    }
    if (filters.inboxOnly === "1") return "Uncategorized";
    return "Transactions";
  }, [categoriesQuery.data, filters]);

  return (
    <ScreenChrome title={title} leading="none">
      <View style={{ flex: 1, backgroundColor }}>
        <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
          <FinancesSubnav />
        </View>
        <FinancesTransactionList filters={filters} />
      </View>
    </ScreenChrome>
  );
}
