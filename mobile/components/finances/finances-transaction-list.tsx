import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import {
  ActivityIndicator, Pressable, ScrollView, SectionList, View, type StyleProp, type ViewStyle,
} from "react-native";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { ChevronRightIcon } from "@/components/ui/icons";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { formatPlaidFreshnessLabel } from "@/lib/finance/plaid-freshness";
import { validBillDate } from "@/lib/finance/report-policy";
import { stillInRegister } from "@/lib/finance/transaction-edit";
import {
  fetchFinanceAccounts, fetchFinanceCategories, fetchFinancesTransactions, type FinancesTransaction,
} from "@/src/finances-client";
import { useFinanceQuery, useFinanceRegister, useFinanceState } from "@/src/offline/finance-query";
import { queryErrorMessage, queryKeys, showQueryErrorBanner } from "@/src/query-client";
import { ManualTransaction } from "./manual-transaction";
import { TransactionDateFilter, transactionDateLabel, type TransactionDateBounds } from "./transaction-date-filter";
import { TransactionDetailSheet, transactionAmount, transactionStatus, transactionTitle } from "./transaction-detail-sheet";

function dayHeaderLabel(dayKey: string) {
  return new Date(`${dayKey}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export type FinancesTxnListFilters = TransactionDateBounds & {
  readonly categoryId?: string;
  readonly groupId?: string;
  readonly groupName?: string;
  readonly accountId?: string;
  readonly inboxOnly?: string;
  readonly spendOnly?: string;
  readonly entityId?: string;
  readonly q?: string;
};

function selected(value?: string) {
  return value === "1" || value === "true";
}

function FilterChip({ label, remove }: { label: string; remove: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${label} filter`}
      className="min-h-11 flex-row items-center gap-1 self-start rounded-full bg-muted px-3"
      onPress={remove}>
      <Text variant="caption" weight="medium">{label}</Text>
      <Text variant="caption" accessible={false}>×</Text>
    </Pressable>
  );
}

/** Search and filters stay mounted while the transaction sheet is open. */
export function FinancesTransactionList({
  filters, onFiltersChange, ListHeaderComponent, contentContainerStyle, style,
}: {
  readonly filters: FinancesTxnListFilters;
  readonly onFiltersChange?: (next: FinancesTxnListFilters) => void;
  readonly ListHeaderComponent?: ReactElement;
  readonly contentContainerStyle?: StyleProp<ViewStyle>;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const { ready, pending, offline } = useFinanceState();
  const [adding, setAdding] = useState(false);
  const [detail, setDetail] = useState<FinancesTransaction | null>(null);
  const [datesOpen, setDatesOpen] = useState(false);
  const [overrides, setOverrides] = useState<Partial<FinancesTxnListFilters>>({});
  const [search, setSearch] = useState(filters.q ?? "");
  const backgroundColor = useCSSVariable("--color-background") as string | undefined;

  const effective = useMemo(() => ({ ...filters, ...overrides }), [filters, overrides]);
  const pushFilters = useCallback((changes: Partial<FinancesTxnListFilters>) => {
    if (onFiltersChange) onFiltersChange({ ...effective, ...changes });
    else setOverrides(previous => ({ ...previous, ...changes }));
  }, [effective, onFiltersChange]);
  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === (effective.q ?? "")) return;
    const timer = setTimeout(() => pushFilters({ q: trimmed || undefined }), 250);
    return () => clearTimeout(timer);
  }, [search, effective.q, pushFilters]);

  const buildParams = useCallback((cursor?: string | null) => {
    const params = new URLSearchParams();
    for (const key of ["from", "to", "year", "month", "categoryId", "groupId", "groupName",
      "accountId", "inboxOnly", "spendOnly", "entityId", "q"] as const) {
      const value = effective[key];
      if (value) params.set(key, value);
    }
    params.set("limit", "50");
    if (cursor) params.set("cursor", cursor);
    return params;
  }, [effective]);
  const paramsKey = buildParams().toString();
  const { from, to } = effective;
  const invalidDates = !validBillDate(from ?? "") || !validBillDate(to ?? "") || Boolean(from && to && from >= to);
  const transactions = useInfiniteQuery({
    queryKey: queryKeys.financesTransactions(paramsKey),
    enabled: !invalidDates && !offline && !pending,
    queryFn: ({ pageParam }) => fetchFinancesTransactions(buildParams(pageParam), { includeMeta: pageParam == null }),
    initialPageParam: null as string | null,
    getNextPageParam: page => page.nextCursor ?? undefined,
    staleTime: 30_000,
  });
  const local = useFinanceRegister(paramsKey, invalidDates ? undefined : transactions);
  const freshness = transactions.data?.pages[0]?.freshness;
  const bankNotice = !local && freshness?.staleItemCount
    ? formatPlaidFreshnessLabel(freshness, { formatDistance: date => date.toLocaleDateString() })
    : null;
  const options = local?.filterOptions ?? transactions.data?.pages[0]?.filterOptions;
  const accountsQuery = useFinanceQuery({
    queryKey: queryKeys.financesAccounts, queryFn: fetchFinanceAccounts, staleTime: 60_000,
    enabled: adding || Boolean(effective.accountId || effective.entityId),
  });
  const categoriesQuery = useFinanceQuery({
    queryKey: queryKeys.financesCategories, queryFn: fetchFinanceCategories, staleTime: 60_000,
    enabled: adding || Boolean(effective.categoryId || effective.groupId),
  });
  const accounts = accountsQuery.data?.accounts ?? [];
  const categoryGroups = categoriesQuery.data?.groups ?? [];
  const account = accounts.find(row => row.id === effective.accountId);
  const entity = accounts.find(row => row.entityId === effective.entityId);

  const sections = useMemo(() => {
    if (invalidDates) return [];
    const sectionsByDay = new Map<string, { title: string; key: string; data: FinancesTransaction[] }>();
    const seen = new Set<string>();
    for (const page of local ? [local] : transactions.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        const key = item.date.slice(0, 10);
        const section = sectionsByDay.get(key);
        if (section) section.data.push(item);
        else sectionsByDay.set(key, { key, title: dayHeaderLabel(key), data: [item] });
      }
    }
    return [...sectionsByDay.values()];
  }, [invalidDates, local, transactions.data?.pages]);

  const accountScoped = Boolean(effective.accountId);
  const renderItem = useCallback(({ item }: { item: FinancesTransaction }) => {
    const title = transactionTitle(item);
    const amount = transactionAmount(item);
    const subtitle = [
      item.localPending ? "Waiting to sync" : null,
      item.counterpartyAccount ? `Transfer → ${item.counterpartyAccount.name}` : item.transferPairId ? "Paired transfer" : null,
      item.category?.name ?? transactionStatus(item.status),
      accountScoped ? null : item.account?.name,
    ].filter(Boolean).join(" · ");
    return (
      <Pressable
        accessibilityRole="button" accessibilityLabel={`${title}, ${amount}`}
        onPress={() => setDetail(item)}
        className="flex-row items-center gap-3 border-b border-border py-3 active:bg-muted/50"
      >
        <View className="min-w-0 flex-1">
          <Text weight="medium" numberOfLines={1}>{title}</Text>
          <Text variant="secondary" numberOfLines={1}>{subtitle}</Text>
        </View>
        <View className="items-end">
          <Text weight="medium" className={`text-right tabular-nums ${item.amount > 0 ? "text-emerald-600 dark:text-emerald-400" : ""}`}>
            {amount}
          </Text>
          {accountScoped && item.balanceAfterLabel &&
            <Text variant="caption" className="tabular-nums">Est. balance {item.balanceAfterLabel}</Text>}
        </View>
        <Icon as={ChevronRightIcon} size={16} className="text-muted-foreground" />
      </Pressable>
    );
  }, [accountScoped]);

  const inboxGroup = effective.groupName?.toLowerCase() === "inbox" && !effective.groupId && !effective.categoryId;
  const needsReview = selected(effective.inboxOnly) || inboxGroup;
  const clearReview = () => pushFilters({ inboxOnly: undefined, ...(inboxGroup && { groupName: undefined }) });
  const clearDates = () => pushFilters({ from: undefined, to: undefined, year: undefined, month: undefined });
  const dateLabel = transactionDateLabel(effective);
  const chips: { label: string; remove: () => void }[] = [];
  if (effective.q) chips.push({ label: `Search: ${effective.q}`, remove: () => { setSearch(""); pushFilters({ q: undefined }); } });
  if (dateLabel) chips.push({ label: dateLabel, remove: clearDates });
  if (onFiltersChange) {
    if (needsReview) chips.push({ label: "Needs review", remove: clearReview });
    if (effective.accountId) chips.push({
      label: account?.name ?? options?.accounts.find(row => row.id === effective.accountId)?.name ?? "Account",
      remove: () => pushFilters({ accountId: undefined }),
    });
    if (effective.categoryId) chips.push({
      label: options?.categories.find(row => row.id === effective.categoryId)?.name ??
        categoryGroups.flatMap(group => group.categories).find(row => row.id === effective.categoryId)?.name ?? "Category",
      remove: () => pushFilters({ categoryId: undefined }),
    });
    if (effective.groupId || effective.groupName && !inboxGroup) chips.push({
      label: categoryGroups.find(row => row.id === effective.groupId)?.name ?? effective.groupName ?? "Category group",
      remove: () => pushFilters({ groupId: undefined, groupName: undefined }),
    });
    if (effective.entityId) chips.push({ label: entity?.entityName ?? "Entity", remove: () => pushFilters({ entityId: undefined }) });
    if (selected(effective.spendOnly)) chips.push({ label: "Posted USD spending", remove: () => pushFilters({ spendOnly: undefined }) });
  }
  const refresh = () => { void transactions.refetch(); };
  const hasData = Boolean(local || transactions.data);
  const showError = showQueryErrorBanner(offline, transactions.error);
  const hasNext = !local && !offline && transactions.hasNextPage;

  return (
    <View style={[{ flex: 1, backgroundColor }, style]}>
      <View className="gap-2 border-b border-border px-4 pb-2 pt-2">
        <TextField accessibilityLabel="Search transactions" value={search} onChangeText={setSearch}
          placeholder="Search transactions" returnKeyType="search" autoCorrect={false} />
        <View className="flex-row items-center gap-2">
          <Button label="Dates" size="inline" variant="secondary" onPress={() => setDatesOpen(true)} />
          {onFiltersChange && <Pressable accessibilityRole="button" accessibilityState={{ selected: Boolean(needsReview) }}
            accessibilityHint="Show uncategorized transactions"
            className={`min-h-11 justify-center rounded-full border border-border px-3 ${needsReview ? "bg-muted" : ""}`}
            onPress={needsReview ? clearReview : () => pushFilters({ inboxOnly: "1" })}>
            <Text weight="medium">Needs review</Text>
          </Pressable>}
        </View>
        {chips.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 6 }}>
          {chips.map(({ label, remove }, index) => <FilterChip key={`${index}:${label}`} label={label} remove={remove} />)}
        </ScrollView>}
      </View>
      <SectionList
        testID="transactions-register"
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentInsetAdjustmentBehavior="never"
        style={{ flex: 1 }} sections={sections} keyExtractor={item => item.id}
        contentContainerStyle={[{ paddingHorizontal: 16, paddingBottom: hubListContentBottom({ withFab: false }) }, contentContainerStyle]}
        ListHeaderComponent={
          <View className="gap-2">
            {ListHeaderComponent}
            {hasData && <OfflineBanner compact />}
            {bankNotice && <Text variant="caption">{bankNotice}</Text>}
            {local && !offline && !pending && !transactions.isError && <Text variant="caption">Refreshing saved transactions…</Text>}
            {account && <View>
              <Text weight="semibold">{account.name}</Text>
              <Text variant="secondary">{account.balanceLabel}{account.institutionName ? ` · ${account.institutionName}` : ""}</Text>
            </View>}
            {ready && onFiltersChange && (adding
              ? <ManualTransaction accounts={accounts} groups={categoryGroups} initialAccount={effective.accountId}
                  onDone={() => setAdding(false)} />
              : <Button label="Add transaction" variant="secondary" onPress={() => setAdding(true)} />)}
            {hasData && showError && <RetryBanner message="Transactions may be incomplete." onPress={refresh} />}
          </View>
        }
        ListEmptyComponent={invalidDates
          ? <Text variant="secondary" className="py-4">Choose a valid date range.</Text>
          : offline && !hasData
            ? <ErrorState variant="offline" compact message="Reconnect to load transactions for these filters." />
            : showError && !hasData
              ? <RetryBanner message={queryErrorMessage(transactions.error, "Couldn’t load transactions.")} onPress={refresh} />
              : !hasData && transactions.isPending ? <ActivityIndicator />
                : <Text variant="secondary" className="py-4">
                    {effective.q ? "No matching transactions." : "No transactions for these filters."}
                  </Text>}
        ListFooterComponent={hasNext ? (
          <Button label="Load more" variant="quiet" loading={transactions.isFetchingNextPage}
            onPress={() => void transactions.fetchNextPage()} />
        ) : undefined}
        renderSectionHeader={({ section }) => <View style={{ backgroundColor }} className="pb-1.5 pt-3">
          <Text variant="caption" weight="semibold">{section.title}</Text>
        </View>}
        renderItem={renderItem}
        stickySectionHeadersEnabled
      />
      {datesOpen && <TransactionDateFilter value={effective} onClose={() => setDatesOpen(false)} onChange={pushFilters} />}
      {detail && <TransactionDetailSheet key={detail.id} transaction={detail} onClose={() => setDetail(null)}
        onRefresh={refresh} staleReason={transactions.isError ? "Refresh the register before reviewing or setting a default."
          : local ? "Refreshing transactions…" : undefined}
        remainsInList={row => stillInRegister(row, new URLSearchParams(paramsKey))} />}
    </View>
  );
}
