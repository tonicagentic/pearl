import { useEffect, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useCSSVariable } from "uniwind";

import {
  FinancesTransactionList,
  type FinancesTxnListFilters,
} from "@/components/finances/finances-transaction-list";
import { ScreenChrome } from "@/components/navigation/screen-chrome";

function paramOne(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Dedicated Transactions screen with full search and query-param pre-filtering. */
export function FinancesTransactionsScreen() {
  const params = useLocalSearchParams<{
    from?: string | string[];
    to?: string | string[];
    year?: string | string[];
    month?: string | string[];
    categoryId?: string | string[];
    groupId?: string | string[];
    groupName?: string | string[];
    accountId?: string | string[];
    inboxOnly?: string | string[];
    q?: string | string[];
  }>();

  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const [filters, setFilters] = useState<FinancesTxnListFilters>(() => ({
    from: paramOne(params.from),
    to: paramOne(params.to),
    year: paramOne(params.year),
    month: paramOne(params.month),
    categoryId: paramOne(params.categoryId),
    groupId: paramOne(params.groupId),
    groupName: paramOne(params.groupName),
    accountId: paramOne(params.accountId),
    inboxOnly: paramOne(params.inboxOnly),
    q: paramOne(params.q),
  }));

  // Sync if navigated again with new query params.
  useEffect(() => {
    const next: FinancesTxnListFilters = {
      from: paramOne(params.from),
      to: paramOne(params.to),
      year: paramOne(params.year),
      month: paramOne(params.month),
      categoryId: paramOne(params.categoryId),
      groupId: paramOne(params.groupId),
      groupName: paramOne(params.groupName),
      accountId: paramOne(params.accountId),
      inboxOnly: paramOne(params.inboxOnly),
      q: paramOne(params.q),
    };
    setFilters((prev) => {
      if (
        prev.from === next.from &&
        prev.to === next.to &&
        prev.year === next.year &&
        prev.month === next.month &&
        prev.categoryId === next.categoryId &&
        prev.groupId === next.groupId &&
        prev.groupName === next.groupName &&
        prev.accountId === next.accountId &&
        prev.inboxOnly === next.inboxOnly &&
        prev.q === next.q
      ) {
        return prev;
      }
      return next;
    });
  }, [
    params.accountId,
    params.categoryId,
    params.from,
    params.groupId,
    params.groupName,
    params.inboxOnly,
    params.month,
    params.q,
    params.to,
    params.year,
  ]);

  const title = filters.inboxOnly === "1" ? "Inbox" : "Transactions";

  return (
    <ScreenChrome title={title} leading="back">
      <View style={{ flex: 1, backgroundColor }}>
        <FinancesTransactionList
          filters={filters}
          onFiltersChange={setFilters}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: 40,
          }}
        />
      </View>
    </ScreenChrome>
  );
}
