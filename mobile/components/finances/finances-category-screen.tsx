import { useMemo } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { FinancesTransactionList } from "@/components/finances/finances-transaction-list";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { Text } from "@/components/ui/text";
import { fetchMonthSpendSummary } from "@/src/finances-client";
import {
  FINANCES_UNCATEGORIZED_ID,
} from "@/src/spend-sankey";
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

function moneyLabel(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(Math.abs(amount));
}

function percentLabel(amount: number, total: number) {
  if (total < 0.0001) return "0%";
  return `${Math.round((amount / total) * 100)}% of spend`;
}

/** Category hub: month total, share of spend, then filtered transactions. */
export function FinancesCategoryScreen({
  categoryRouteId,
}: {
  readonly categoryRouteId: string;
}) {
  const params = useLocalSearchParams<{
    year?: string;
    month?: string;
  }>();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const borderColor = useCSSVariable("--color-border") as string | undefined;

  const now = new Date();
  const year = Number(firstParam(params.year)) || now.getFullYear();
  const month = Number(firstParam(params.month)) || now.getMonth() + 1;
  const isUncategorized = categoryRouteId === FINANCES_UNCATEGORIZED_ID;
  const categoryId = isUncategorized ? null : categoryRouteId;

  const summaryQuery = useQuery({
    queryKey: queryKeys.financesMonth(year, month),
    queryFn: () => fetchMonthSpendSummary({ year, month }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const summary = summaryQuery.data;
  const category = useMemo(() => {
    if (!summary) return null;
    if (isUncategorized) {
      return (
        summary.categories.find((c) => c.categoryId == null) ?? {
          categoryId: null,
          groupId: null,
          name: "Uncategorized",
          groupName: "Inbox",
          amount: 0,
        }
      );
    }
    return (
      summary.categories.find((c) => c.categoryId === categoryId) ?? null
    );
  }, [categoryId, isUncategorized, summary]);

  const shareLabel =
    summary && category
      ? percentLabel(category.amount, summary.totalSpent)
      : null;

  const filters = useMemo(() => {
    if (!summary) {
      return {
        year: String(year),
        month: String(month),
        ...(categoryId
          ? { categoryId }
          : { inboxOnly: "1" as const }),
      };
    }
    return {
      from: summary.from.slice(0, 10),
      to: summary.to.slice(0, 10),
      year: String(year),
      month: String(month),
      ...(categoryId
        ? { categoryId }
        : { inboxOnly: "1" as const }),
    };
  }, [categoryId, month, summary, year]);

  const title = category?.name ?? (isUncategorized ? "Uncategorized" : "Category");

  const header = (
    <View
      style={{
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 16,
        gap: 6,
        borderBottomWidth: 1,
        borderBottomColor: borderColor,
        marginBottom: 4,
      }}
    >
      {category?.groupName ? (
        <Text variant="caption" tone="muted">
          {category.groupName}
        </Text>
      ) : null}
      <Text variant="secondary" tone="muted">
        {monthLabel(year, month)}
      </Text>
      <View
        style={{
          flexDirection: "row",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <Text variant="title" weight="semibold">
          {category ? moneyLabel(category.amount) : "—"}
        </Text>
        {shareLabel ? (
          <Text variant="secondary" tone="muted">
            {shareLabel}
          </Text>
        ) : null}
      </View>
    </View>
  );

  if (summaryQuery.isPending && !summary) {
    return (
      <ScreenChrome title={title} leading="back">
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor,
          }}
        >
          <ActivityIndicator />
        </View>
      </ScreenChrome>
    );
  }

  return (
    <ScreenChrome title={title} leading="back">
      <View style={{ flex: 1, backgroundColor }}>
        <FinancesTransactionList
          filters={filters}
          ListHeaderComponent={header}
        />
      </View>
    </ScreenChrome>
  );
}
