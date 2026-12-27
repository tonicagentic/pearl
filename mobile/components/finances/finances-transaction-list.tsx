import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import {
  ActivityIndicator, Pressable, ScrollView, SectionList, View, type StyleProp, type ViewStyle,
} from "react-native";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { CalendarIcon, ListFilterIcon, XIcon, type LucideIcon } from "@/components/ui/icons";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { SearchField } from "@/components/ui/text-field";
import { formatPlaidFreshnessLabel } from "@/lib/finance/plaid-freshness";
import { validBillDate } from "@/lib/finance/report-policy";
import { stillInRegister } from "@/lib/finance/transaction-edit";
import { cn } from "@/lib/utils";
import {
  fetchFinanceAccounts, fetchFinanceCategories, fetchFinancesTransactions, type FinancesTransaction,
} from "@/src/finances-client";
import { useFinanceQuery, useFinanceRegister, useFinanceState } from "@/src/offline/finance-query";
import { queryErrorMessage, queryKeys, showQueryErrorBanner } from "@/src/query-client";
import { FinanceTargetPicker } from "./finance-target-picker";
import { FinanceButton as Button, FINANCE_GUTTER, FinanceCard, FinanceEmpty, FinanceSheet, financeDate } from "./finance-ui";
import { ManualTransaction } from "./manual-transaction";
import { TransactionDateFilter, transactionDateLabel, type TransactionDateBounds } from "./transaction-date-filter";
import { TransactionDetailSheet } from "./transaction-detail-sheet";
import { TransactionRow } from "./transaction-row";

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

function FilterPill({ label, icon, active, onPress, accessibilityLabel, selected }: {
  label: string; icon?: LucideIcon; active?: boolean; onPress: () => void; accessibilityLabel?: string; selected?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={selected === undefined ? undefined : { selected }} onPress={onPress}
      className={cn("min-h-9 flex-row items-center gap-1.5 rounded-full px-3 active:opacity-70",
        active ? "bg-foreground" : "bg-muted")}>
      {icon ? <Icon as={icon} size={14} className={active ? "text-background" : "text-muted-foreground"} /> : null}
      <Text variant="secondary" weight="medium" numberOfLines={1} className={active ? "text-background" : "text-foreground"}>
        {label}
      </Text>
    </Pressable>
  );
}

function FilterChip({ label, remove }: { label: string; remove: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${label} filter`}
      className="min-h-9 flex-row items-center gap-1 rounded-full border border-border pl-3 pr-2.5 active:opacity-70"
      onPress={remove}>
      <Text variant="secondary" weight="medium" tone="default" numberOfLines={1}>{label}</Text>
      <Icon as={XIcon} size={13} className="text-muted-foreground" />
    </Pressable>
  );
}

/** Search and filters stay mounted while the transaction sheet is open. */
export function FinancesTransactionList({
  filters, onFiltersChange, ListHeaderComponent, contentContainerStyle, style, adding = false, onAdded,
}: {
  readonly adding?: boolean;
  readonly onAdded?: () => void;
  readonly filters: FinancesTxnListFilters;
  readonly onFiltersChange?: (next: FinancesTxnListFilters) => void;
  readonly ListHeaderComponent?: ReactElement;
  readonly contentContainerStyle?: StyleProp<ViewStyle>;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const { ready, pending, offline } = useFinanceState();
  const [filtersOpen, setFiltersOpen] = useState(false);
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
    enabled: adding || filtersOpen || Boolean(effective.accountId || effective.entityId),
  });
  const categoriesQuery = useFinanceQuery({
    queryKey: queryKeys.financesCategories, queryFn: fetchFinanceCategories, staleTime: 60_000,
    enabled: adding || filtersOpen || Boolean(effective.categoryId || effective.groupId),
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
        else sectionsByDay.set(key, { key, title: financeDate(key, { weekday: true }), data: [item] });
      }
    }
    return [...sectionsByDay.values()];
  }, [invalidDates, local, transactions.data?.pages]);

  const accountScoped = Boolean(effective.accountId);
  const renderItem = useCallback(({ item, index }: { item: FinancesTransaction; index: number }) => (
    <TransactionRow row={item} onPress={() => setDetail(item)} showAccount={!accountScoped}
      showBalance={accountScoped} divider={index > 0} flush />
  ), [accountScoped]);

  const inboxGroup = effective.groupName?.toLowerCase() === "inbox" && !effective.groupId && !effective.categoryId;
  const needsReview = selected(effective.inboxOnly) || inboxGroup;
  const clearReview = () => pushFilters({ inboxOnly: undefined, ...(inboxGroup && { groupName: undefined }) });
  const dateLabel = transactionDateLabel(effective);
  const chips: { label: string; remove: () => void }[] = [];
  if (onFiltersChange) {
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
    if (selected(effective.spendOnly)) chips.push({ label: "Spending only", remove: () => pushFilters({ spendOnly: undefined }) });
  }
  const refresh = () => { void transactions.refetch(); };
  const hasData = Boolean(local || transactions.data);
  const showError = showQueryErrorBanner(offline, transactions.error);
  const hasNext = !local && !offline && transactions.hasNextPage;
  const accountOptions = accounts.length ? accounts.map(a => ({ id: a.id, name: a.name, groupName: a.institutionName ?? undefined }))
    : options?.accounts ?? [];
  const categoryOptions = categoryGroups.length
    ? categoryGroups.filter(g => g.kind !== "inbox").flatMap(g => g.categories.filter(c => c.slug !== "uncategorized")
      .map(c => ({ id: c.id, name: c.name, groupName: g.name })))
    : (options?.categories ?? []).filter(c => c.slug !== "uncategorized");

  return (
    <View style={[{ flex: 1, backgroundColor }, style]}>
      <View className="gap-2.5 pb-2 pt-2">
        <SearchField containerStyle={{ marginHorizontal: FINANCE_GUTTER }} accessibilityLabel="Search transactions"
          value={search} onChangeText={setSearch} placeholder="Search transactions" returnKeyType="search" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: FINANCE_GUTTER }}>
          <FilterPill label={dateLabel ?? "All dates"} icon={CalendarIcon}
            active={!!dateLabel} accessibilityLabel={`Dates, ${dateLabel ?? "All dates"}`} onPress={() => setDatesOpen(true)} />
          {onFiltersChange && <>
            <FilterPill label="Uncategorized" active={Boolean(needsReview)} selected={Boolean(needsReview)}
              onPress={needsReview ? clearReview : () => pushFilters({ inboxOnly: "1", categoryId: undefined })} />
            <FilterPill label={chips.length ? `Filters (${chips.length})` : "Filters"} icon={ListFilterIcon}
              accessibilityLabel="Filters" onPress={() => setFiltersOpen(true)} />
            {chips.map(({ label, remove }, index) => <FilterChip key={`${index}:${label}`} label={label} remove={remove} />)}
          </>}
        </ScrollView>
      </View>
      <SectionList
        testID="transactions-register"
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentInsetAdjustmentBehavior="never"
        style={{ flex: 1 }} sections={sections} keyExtractor={item => item.id}
        contentContainerStyle={[{ paddingHorizontal: FINANCE_GUTTER, paddingBottom: hubListContentBottom({ withFab: false }) }, contentContainerStyle]}
        ListHeaderComponent={
          <View className="gap-2">
            {ListHeaderComponent}
            {hasData && <OfflineBanner compact className="px-0" />}
            {bankNotice && <Text variant="caption">{bankNotice}</Text>}
            {local && !offline && !pending && !transactions.isError && <Text variant="caption">Refreshing saved transactions…</Text>}
            {account && <FinanceCard className="gap-1">
              <Text variant="secondary">{account.name}{account.institutionName ? ` · ${account.institutionName}` : ""}</Text>
              <Text variant="title" weight="semibold">{account.balanceLabel}</Text>
            </FinanceCard>}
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
                : <FinanceCard flush className="mt-3">
                    <FinanceEmpty title={effective.q ? "No matching transactions" : "No transactions"}
                      detail={needsReview ? "Everything here has a category." : "Try a different search or date range."} />
                  </FinanceCard>}
        ListFooterComponent={hasNext ? (
          <Button label="Load more" variant="quiet" loading={transactions.isFetchingNextPage}
            onPress={() => void transactions.fetchNextPage()} />
        ) : undefined}
        renderSectionHeader={({ section }) => <View style={{ backgroundColor }} className="pb-1 pt-4">
          <Text variant="caption" weight="semibold">{section.title}</Text>
        </View>}
        renderItem={renderItem}
        stickySectionHeadersEnabled
      />
      {datesOpen && <TransactionDateFilter value={effective} onClose={() => setDatesOpen(false)} onChange={pushFilters} />}
      <FinanceSheet open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filters">
        <FinanceTargetPicker label="Account" options={accountOptions} value={effective.accountId ?? ""}
          emptyLabel="All accounts" onChange={id => pushFilters({ accountId: id || undefined })} />
        <FinanceTargetPicker label="Category" options={categoryOptions} value={effective.categoryId ?? ""}
          emptyLabel="All categories" onChange={id => pushFilters({
            categoryId: id || undefined,
            ...(id && { groupId: undefined, groupName: undefined, inboxOnly: undefined }),
          })} />
        <Button label="Done" onPress={() => setFiltersOpen(false)} />
        {chips.length ? <Button label="Clear filters" variant="ghost" onPress={() => pushFilters({
          accountId: undefined, categoryId: undefined, groupId: undefined, entityId: undefined, spendOnly: undefined,
          ...(!inboxGroup && { groupName: undefined }),
        })} /> : null}
      </FinanceSheet>
      {ready && onFiltersChange && onAdded ? (
        <FinanceSheet open={adding} onClose={onAdded} title="Add transaction">
          <ManualTransaction accounts={accounts} groups={categoryGroups} initialAccount={effective.accountId}
            onDone={onAdded} />
        </FinanceSheet>
      ) : null}
      {detail && <TransactionDetailSheet key={detail.id} transaction={detail} onClose={() => setDetail(null)}
        onRefresh={refresh} staleReason={transactions.isError ? "Refresh transactions before reviewing or setting a default."
          : local ? "Refreshing transactions…" : undefined}
        remainsInList={row => stillInRegister(row, new URLSearchParams(paramsKey))} />}
    </View>
  );
}
