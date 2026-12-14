import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  type ReactElement } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  SectionList,
  View,
  type StyleProp,
  type ViewStyle } from "react-native";
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { TextField } from "@/components/ui/text-field";
import { Icon } from "@/components/ui/icon";
import { ChevronRightIcon } from "@/components/ui/icons";
import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import {
  fetchFinanceAccounts,
  fetchFinanceCategories,
  fetchFinanceMerchants,
  fetchFinancesTransactions,
  patchFinanceTransaction,
  type FinanceMerchant,
  type FinancesTransaction,
  type FinancesTransactionsPayload } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { validBillDate } from "@/lib/finance/report-policy";
import {
  isRetryableMutationError,
  useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner } from "@/src/query-client";

function moneyLabel(amount: number, amountLabel?: string) {
  if (amountLabel) return amountLabel;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    signDisplay: "exceptZero",
  }).format(amount);
}

function dayKeyFromIso(iso: string) {
  return iso.slice(0, 10);
}

function dayHeaderLabel(dayKey: string) {
  const [y, m, d] = dayKey.split("-").map(Number);
  if (!y || !m || !d) return dayKey;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric" });
}

function amountColor(amount: number, muted?: string) {
  if (amount > 0) return "#059669";
  return muted;
}

function statusLabel(status: FinancesTransaction["status"]) {
  switch (status) {
    case "pending":
      return "Pending";
    case "inbox":
      return "Inbox";
    case "categorized":
      return "Categorized";
    case "cleared":
      return "Reviewed";
    default:
      return "Unknown";
  }
}

export type FinancesTxnListFilters = {
  readonly from?: string;
  readonly to?: string;
  readonly year?: string;
  readonly month?: string;
  readonly categoryId?: string;
  readonly groupId?: string;
  readonly groupName?: string;
  readonly accountId?: string;
  readonly inboxOnly?: string;
  readonly spendOnly?: string;
  readonly entityId?: string;
  readonly q?: string;
};

/** Infinite transaction list — date sections and detail sheet. */
export function FinancesTransactionList({
  filters,
  onFiltersChange,
  ListHeaderComponent,
  contentContainerStyle,
  style }: {
  readonly filters: FinancesTxnListFilters;
  readonly onFiltersChange?: (next: FinancesTxnListFilters) => void;
  readonly ListHeaderComponent?: ReactElement;
  readonly contentContainerStyle?: StyleProp<ViewStyle>;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FinancesTransaction | null>(null);
  const [detailCategoryId, setDetailCategoryId] = useState("");
  const [detailMerchantId, setDetailMerchantId] = useState("");
  const [detailBillId, setDetailBillId] = useState("");
  const [detailWhy, setDetailWhy] = useState("");
  const [detailCounterpartyId, setDetailCounterpartyId] = useState("");
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [categorySearch, setCategorySearch] = useState("");
  const [localOverridesFilters, setLocalOverridesFilters] = useState<{
    q?: string;
    from?: string;
    to?: string;
    accountId?: string;
  }>({});
  const [searchDraft, setSearchDraft] = useState(filters.q ?? "");

  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;

  const effectiveFilters = useMemo(
    () => ({ ...filters, ...localOverridesFilters }),
    [filters, localOverridesFilters],
  );

  const inboxOnly = effectiveFilters.inboxOnly === "1";

  const pushFilters = useCallback(
    (next: FinancesTxnListFilters) => {
      if (onFiltersChange) {
        onFiltersChange(next);
        return;
      }
      setLocalOverridesFilters({
        q: next.q,
        from: next.from,
        to: next.to,
        accountId: next.accountId });
    },
    [onFiltersChange],
  );

  const accountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: 60_000,
    enabled: detail !== null || Boolean(effectiveFilters.accountId) });

  const categoriesQuery = useQuery({
    queryKey: queryKeys.financesCategories,
    queryFn: fetchFinanceCategories,
    staleTime: 60_000,
    enabled: detail !== null });

  const merchantsQuery = useQuery({
    queryKey: queryKeys.financesMerchants,
    queryFn: fetchFinanceMerchants,
    staleTime: 60_000,
    enabled: detail !== null });

  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === (effectiveFilters.q ?? "").trim()) return;
    const t = setTimeout(() => {
      pushFilters({
        ...effectiveFilters,
        ...(trimmed ? { q: trimmed } : { q: undefined }) });
    }, 250);
    return () => clearTimeout(t);
  }, [searchDraft, effectiveFilters, pushFilters]);

  const openDetail = useCallback((item: FinancesTransaction) => {
    setDetail(item);
    setDetailCategoryId(item.category?.id ?? "");
    setDetailMerchantId(item.merchant?.id ?? "");
    setDetailBillId(item.billId ?? item.bill?.id ?? "");
    setDetailWhy(item.why ?? "");
    setDetailCounterpartyId(item.counterpartyAccount?.id ?? "");
    setCategorySearch("");
    setCategoryPickerOpen(false);
  }, []);

  const buildParams = useCallback(
    (cursor?: string | null) => {
      const p = new URLSearchParams();
      if (effectiveFilters.from) p.set("from", effectiveFilters.from);
      if (effectiveFilters.to) p.set("to", effectiveFilters.to);
      if (effectiveFilters.year) p.set("year", effectiveFilters.year);
      if (effectiveFilters.month) p.set("month", effectiveFilters.month);
      if (effectiveFilters.categoryId)
        p.set("categoryId", effectiveFilters.categoryId);
      if (effectiveFilters.groupId) p.set("groupId", effectiveFilters.groupId);
      if (effectiveFilters.groupName)
        p.set("groupName", effectiveFilters.groupName);
      if (effectiveFilters.accountId)
        p.set("accountId", effectiveFilters.accountId);
      if (effectiveFilters.inboxOnly)
        p.set("inboxOnly", effectiveFilters.inboxOnly);
      if (effectiveFilters.spendOnly) p.set("spendOnly", effectiveFilters.spendOnly);
      if (effectiveFilters.entityId) p.set("entityId", effectiveFilters.entityId);
      if (effectiveFilters.q) p.set("q", effectiveFilters.q);
      p.set("limit", "50");
      if (cursor) p.set("cursor", cursor);
      return p;
    },
    [effectiveFilters],
  );

  const paramsKey = buildParams().toString();
  const { from, to } = effectiveFilters;
  const invalidDates = !validBillDate(from ?? "") || !validBillDate(to ?? "") ||
    !!(from && to && from >= to);

  const transactionsQuery = useInfiniteQuery({
    queryKey: queryKeys.financesTransactions(paramsKey),
    enabled: !invalidDates,
    queryFn: ({ pageParam }) =>
      fetchFinancesTransactions(buildParams(pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 30_000,
  });

  const items = useMemo(() => {
    const seen = new Set<string>();
    const merged: FinancesTransaction[] = [];
    for (const page of transactionsQuery.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged;
  }, [transactionsQuery.data?.pages]);

  const sections = useMemo(() => {
    const out: { title: string; dayKey: string; data: FinancesTransaction[] }[] =
      [];
    const indexByKey = new Map<string, number>();
    for (const item of items) {
      const dayKey = dayKeyFromIso(item.date);
      const existing = indexByKey.get(dayKey);
      if (existing === undefined) {
        indexByKey.set(dayKey, out.length);
        out.push({
          dayKey,
          title: dayHeaderLabel(dayKey),
          data: [item] });
      } else {
        out[existing]!.data.push(item);
      }
    }
    return out;
  }, [items]);

  const categoryGroups = useMemo(
    () => categoriesQuery.data?.groups ?? [],
    [categoriesQuery.data?.groups],
  );
  const merchants: FinanceMerchant[] = merchantsQuery.data?.merchants ?? [];
  const bills = useMemo(() => {
    for (const page of transactionsQuery.data?.pages ?? []) {
      if (page.filterOptions?.bills?.length) return page.filterOptions.bills;
    }
    return [] as { id: string; name: string; categoryId: string }[];
  }, [transactionsQuery.data?.pages]);
  const selectedGroup = categoryGroups.find((group) =>
    group.categories.some((category) => category.id === detailCategoryId),
  );
  const selectedItem = selectedGroup?.categories.find((category) => category.id === detailCategoryId);
  const selectedCategory = selectedGroup && selectedItem
    ? { ...selectedItem, groupName: selectedGroup.name }
    : null;

  const deferredCategorySearch = useDeferredValue(categorySearch);

  const filteredCategoryGroups = useMemo(() => {
    const q = deferredCategorySearch.trim().toLowerCase();
    if (!q) return categoryGroups;
    return categoryGroups
      .map((g) => ({
        ...g,
        categories: g.categories.filter((c) => {
          const hay = `${c.code ?? ""} ${c.name} ${g.name}`.toLowerCase();
          return hay.includes(q);
        }) }))
      .filter((g) => g.categories.length > 0);
  }, [categoryGroups, deferredCategorySearch]);

  const accounts = accountsQuery.data?.accounts ?? [];
  const selectedAccount =
    accounts.find((a) => a.id === effectiveFilters.accountId) ?? null;

  const nextCursor =
    transactionsQuery.data?.pages.at(-1)?.nextCursor ?? null;
  const loading =
    transactionsQuery.isPending &&
    transactionsQuery.data === undefined;
  const showError =
    showQueryErrorBanner(offline, transactionsQuery.error) &&
    items.length === 0;

  const loadMore = useCallback(() => {
    if (!nextCursor || transactionsQuery.isFetchingNextPage) return;
    void transactionsQuery.fetchNextPage();
  }, [nextCursor, transactionsQuery]);


  const setDateFilter = (key: "from" | "to", value: string) => {
    pushFilters({
      ...effectiveFilters,
      ...(value ? { [key]: value } : { [key]: undefined }) });
  };

  const applyTransactionPatch = useCallback(
    (id: string, patch: Partial<FinancesTransaction>) => {
      setDetail((prev) => (prev?.id === id ? { ...prev, ...patch } : prev));
      // Overview stores one page, whereas the register stores an infinite query.
      const patchPage = (page: FinancesTransactionsPayload) => {
        if (!page.items.some((item) => item.id === id)) return page;
        return {
          ...page,
          items: page.items.map((item) => item.id === id ? { ...item, ...patch } : item),
        };
      };
      queryClient.setQueriesData<InfiniteData<FinancesTransactionsPayload> | FinancesTransactionsPayload>(
        { queryKey: ["finances-transactions"] },
        (current) => {
          if (!current) return current;
          if ("items" in current) return patchPage(current);
          return { ...current, pages: current.pages.map(patchPage) };
        },
      );
    },
    [queryClient],
  );

  const onClear = async (row: FinancesTransaction) => {
    if (row.status !== "categorized" && row.status !== "cleared") return;
    const clear = row.status !== "cleared";
    const payload = { reconcile: clear };
    const optimisticPatch: Partial<FinancesTransaction> = {
      status: clear ? "cleared" : row.category ? "categorized" : "inbox",
      reconciledAt: clear ? new Date().toISOString() : null };
    const revertPatch: Partial<FinancesTransaction> = {
      status: row.status,
      reconciledAt: row.reconciledAt ?? null };

    applyTransactionPatch(row.id, optimisticPatch);

    if (offline) {
      enqueueMutation({ kind: "finance-txn:patch", id: row.id, payload });
      return;
    }

    setBusyId(row.id);
    try {
      const { item } = await patchFinanceTransaction(row.id, payload);
      applyTransactionPatch(row.id, item);
      void invalidateFinanceQueries(queryClient);
    } catch (cause) {
      if (isRetryableMutationError(cause)) {
        enqueueMutation({ kind: "finance-txn:patch", id: row.id, payload });
      } else {
        applyTransactionPatch(row.id, revertPatch);
        Alert.alert("Review not saved", queryErrorMessage(cause, "Check this transaction and try again."));
      }
    } finally {
      setBusyId(null);
    }
  };

  const onSaveClassify = async (row: FinancesTransaction) => {
    // Never replay a stale copy of every field for a single offline edit.
    const payload = {
      ...(detailCategoryId !== (row.category?.id ?? "") && { categoryId: detailCategoryId || null }),
      ...(detailMerchantId !== (row.merchant?.id ?? "") && { merchantId: detailMerchantId || null }),
      ...(detailBillId !== (row.billId ?? row.bill?.id ?? "") && { billId: detailBillId || null }),
      ...(detailWhy.trim() !== (row.why ?? "") && { why: detailWhy.trim() || null }),
      ...(detailCounterpartyId !== (row.counterpartyAccount?.id ?? "") &&
        { counterpartyAccountId: detailCounterpartyId || null }),
    };

    const nextCategory = payload.categoryId === undefined ? row.category : selectedCategory
      ? {
          id: selectedCategory.id,
          name: selectedCategory.name,
          slug: selectedCategory.slug,
          code: selectedCategory.code,
          groupName: selectedCategory.groupName }
      : null;
    const matchedMerchant = detailMerchantId
      ? merchants.find((m) => m.id === detailMerchantId) ?? null
      : null;
    const matchedBill = detailBillId
      ? bills.find((b) => b.id === detailBillId) ?? null
      : null;
    const matchedCounterparty = detailCounterpartyId
      ? accounts.find((a) => a.id === detailCounterpartyId) ?? null
      : null;

    const optimisticPatch: Partial<FinancesTransaction> = {
      category: nextCategory,
      merchant: payload.merchantId === undefined ? row.merchant : matchedMerchant
        ? { id: matchedMerchant.id, name: matchedMerchant.name }
        : null,
      billId: detailBillId || null,
      bill: payload.billId === undefined ? row.bill : matchedBill ? { id: matchedBill.id, name: matchedBill.name } : null,
      transferPairId: detailCounterpartyId ? row.transferPairId ?? null : null,
      counterpartyAccount: payload.counterpartyAccountId === undefined ? row.counterpartyAccount : matchedCounterparty
        ? {
            id: matchedCounterparty.id,
            name: matchedCounterparty.name,
            type: matchedCounterparty.type }
        : null,
      why: detailWhy.trim() || null,
      status: row.pending ? "pending"
        : !nextCategory || nextCategory.slug === "uncategorized" ? "inbox"
        : row.status === "cleared" ? "cleared" : "categorized" };
    const revertPatch: Partial<FinancesTransaction> = {
      type: row.type,
      category: row.category ?? null,
      merchant: row.merchant ?? null,
      billId: row.billId ?? null,
      bill: row.bill ?? null,
      transferPairId: row.transferPairId ?? null,
      counterpartyAccount: row.counterpartyAccount ?? null,
      why: row.why ?? null,
      status: row.status };

    applyTransactionPatch(row.id, optimisticPatch);

    if (offline) {
      enqueueMutation({ kind: "finance-txn:patch", id: row.id, payload });
      return;
    }

    setBusyId(row.id);
    try {
      const result = await patchFinanceTransaction(row.id, payload);
      const patch: Partial<FinancesTransaction> = {
        type: result.item.type,
        category: result.item.category ?? null,
        merchant: result.item.merchant ?? null,
        billId: result.item.billId ?? null,
        bill: result.item.bill ?? null,
        transferPairId: result.item.transferPairId ?? null,
        counterpartyAccount: result.item.counterpartyAccount ?? null,
        why: result.item.why ?? null,
        status: result.item.status ?? optimisticPatch.status,
        reconciledAt: result.item.reconciledAt ?? null };
      applyTransactionPatch(row.id, patch);
      void invalidateFinanceQueries(queryClient);
      setDetailCategoryId(result.item.category?.id ?? "");
      setDetailMerchantId(result.item.merchant?.id ?? "");
      setDetailBillId(result.item.billId ?? result.item.bill?.id ?? "");
      setDetailCounterpartyId(result.item.counterpartyAccount?.id ?? "");
    } catch (cause) {
      if (isRetryableMutationError(cause)) {
        enqueueMutation({ kind: "finance-txn:patch", id: row.id, payload });
      } else {
        applyTransactionPatch(row.id, revertPatch);
        Alert.alert("Changes not saved", queryErrorMessage(cause, "Refresh this transaction and try again."));
      }
    } finally {
      setBusyId(null);
    }
  };

  const hasAccountFilter = Boolean(effectiveFilters.accountId);

  const renderTransactionItem = useCallback(
    ({ item }: { item: FinancesTransaction }) => (
      <Pressable
        accessibilityRole="button"
        onPress={() => openDetail(item)}
        style={{
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderBottomColor: borderColor,
          flexDirection: "row",
          alignItems: "center",
          gap: 12 }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="body" weight="medium" numberOfLines={1}>
            {item.memo?.trim() || item.merchant?.name || "Transaction"}
          </Text>
          <Text variant="secondary" tone="muted" numberOfLines={1}>
            {item.transferPairId
              ? item.counterpartyAccount?.name
                ? `Paired transfer → ${item.counterpartyAccount.name}`
                : "Paired transfer"
              : item.counterpartyAccount?.name
                ? `Transfer → ${item.counterpartyAccount.name}`
                : item.merchant?.name
                  ? item.merchant.name
                  : item.status
                    ? statusLabel(item.status)
                    : ""}
            {!item.counterpartyAccount?.name &&
            !item.transferPairId &&
            item.category?.name
              ? ` · ${
                  item.category.code
                    ? `${item.category.code} ${item.category.name}`
                    : item.category.name
                }`
              : ""}
            {!hasAccountFilter && item.account?.name
              ? ` · ${item.account.name}`
              : ""}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text
            variant="body"
            weight="medium"
            className="text-right tabular-nums"
            style={{ color: amountColor(item.amount, foregroundColor) }}
          >
            {moneyLabel(item.amount, item.amountLabel)}
          </Text>
          {hasAccountFilter && item.balanceAfterLabel ? (
            <Text variant="caption" tone="muted" className="tabular-nums">
              Bal {item.balanceAfterLabel}
            </Text>
          ) : null}
        </View>
        <Icon as={ChevronRightIcon} size={16} className="text-muted-foreground" />
      </Pressable>
    ),
    [borderColor, foregroundColor, hasAccountFilter, openDetail],
  );

  const detailDirty =
    detail !== null &&
    (detailCategoryId !== (detail.category?.id ?? "") ||
      detailMerchantId !== (detail.merchant?.id ?? "") ||
      detailBillId !== (detail.billId ?? detail.bill?.id ?? "") ||
      detailWhy.trim() !== (detail.why ?? "").trim() ||
      detailCounterpartyId !== (detail.counterpartyAccount?.id ?? ""));

  const filterBar = (
    <View style={{ gap: 10, paddingBottom: 8 }}>
      {transactionsQuery.data ? <OfflineBanner compact /> : null}
      {selectedAccount ? (
        <View>
          <Text variant="body" weight="semibold">
            {selectedAccount.name}
          </Text>
          <Text variant="secondary" tone="muted">
            {selectedAccount.balanceLabel}
            {selectedAccount.institutionName
              ? ` · ${selectedAccount.institutionName}`
              : ""}
          </Text>
        </View>
      ) : null}
      <TextField
        size="compact"
        accessibilityLabel="Search transactions"
        value={searchDraft}
        onChangeText={setSearchDraft}
        placeholder="Search transactions"
      />
      {onFiltersChange ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: inboxOnly }}
          hitSlop={5}
          onPress={() =>
            pushFilters({ ...effectiveFilters, inboxOnly: inboxOnly ? undefined : "1" })
          }
          className="self-start rounded-full border border-border px-3 py-2"
          style={{ opacity: inboxOnly ? 1 : 0.7 }}
        >
          <Text variant="caption" weight="medium">Inbox</Text>
        </Pressable>
      ) : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="caption" tone="muted">
            From (YYYY-MM-DD)
          </Text>
          <TextField
            size="compact"
            value={effectiveFilters.from ?? ""}
            onChangeText={(v) => setDateFilter("from", v.trim())}
            placeholder="2026-01-01"
            autoCapitalize="none"
          />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="caption" tone="muted">
            Before (YYYY-MM-DD)
          </Text>
          <TextField
            size="compact"
            value={effectiveFilters.to ?? ""}
            onChangeText={(v) => setDateFilter("to", v.trim())}
            placeholder="2026-12-31"
            autoCapitalize="none"
          />
        </View>
      </View>
    </View>
  );

  const detailModal = (
    <Modal
      visible={detail !== null}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => {
        setCategoryPickerOpen(false);
        setDetail(null);
      }}
    >
      <View
        style={{
          flex: 1,
          backgroundColor,
          paddingHorizontal: 16,
          paddingTop: 20,
          paddingBottom: 32 }}
      >
        {detail ? (
          <>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 16 }}
            >
              <Text variant="body" weight="semibold" style={{ flex: 1 }}>
                Transaction
              </Text>
              <Pressable
                onPress={() => {
                  setCategoryPickerOpen(false);
                  setDetail(null);
                }}
                hitSlop={8}
              >
                <Text variant="secondary" weight="medium">
                  Close
                </Text>
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: 24 }}>
              <View>
                <Text variant="body" weight="semibold">
                  {detail.memo?.trim() || "Untitled"}
                </Text>
                <Text variant="secondary" tone="muted">
                  {new Date(detail.date).toLocaleDateString("en-US", {
                    timeZone: "UTC",
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric" })}
                  {detail.account?.name ? ` · ${detail.account.name}` : ""}
                </Text>
              </View>
              <View>
                <Text variant="caption" tone="muted">
                  Amount
                </Text>
                <Text
                  variant="body"
                  weight="semibold"
                  style={{
                    fontSize: 28,
                    color: amountColor(detail.amount, foregroundColor) }}
                >
                  {moneyLabel(detail.amount, detail.amountLabel)}
                </Text>
                {effectiveFilters.accountId && detail.balanceAfterLabel ? (
                  <Text variant="secondary" tone="muted">
                    Bal {detail.balanceAfterLabel}
                  </Text>
                ) : null}
              </View>
              <View>
                <Text variant="caption" tone="muted">
                  Status
                </Text>
                <Text variant="body">{statusLabel(detail.status)}</Text>
              </View>
              <View style={{ gap: 8 }}>
                <Text variant="caption" tone="muted">
                  Merchant
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Pressable
                      disabled={busyId === detail.id}
                      onPress={() => setDetailMerchantId("")}
                    >
                      <Text variant="caption">No merchant</Text>
                    </Pressable>
                    {merchants.map((m) => (
                      <Pressable
                        key={m.id}
                        disabled={busyId === detail.id}
                        onPress={() => setDetailMerchantId(m.id)}
                      >
                        <Text variant="caption">{m.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              </View>
              <View style={{ gap: 8 }}>
                <Text variant="caption" tone="muted">
                  What
                </Text>
                <Pressable
                  disabled={busyId === detail.id}
                  onPress={() => setCategoryPickerOpen(true)}
                >
                  <Text variant="body">
                    {selectedCategory
                      ? selectedCategory.code
                        ? `${selectedCategory.code} · ${selectedCategory.name}`
                        : selectedCategory.name
                      : "Uncategorized"}
                  </Text>
                  {selectedCategory ? (
                    <Text variant="caption" tone="muted">
                      {selectedCategory.groupName}
                    </Text>
                  ) : null}
                </Pressable>
              </View>
              <View style={{ gap: 8 }}>
                <Text variant="caption" tone="muted">
                  Bill
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Pressable
                      disabled={busyId === detail.id}
                      onPress={() => setDetailBillId("")}
                    >
                      <Text variant="caption">No bill</Text>
                    </Pressable>
                    {bills.map((b) => (
                      <Pressable
                        key={b.id}
                        disabled={busyId === detail.id}
                        onPress={() => setDetailBillId(b.id)}
                      >
                        <Text variant="caption">{b.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              </View>
              <View style={{ gap: 8 }}>
                <Text variant="caption" tone="muted">
                  Transfer to…
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Pressable
                      disabled={busyId === detail.id}
                      onPress={() => setDetailCounterpartyId("")}
                    >
                      <Text variant="caption">Not a transfer</Text>
                    </Pressable>
                    {accounts
                      .filter((a) => a.id !== detail.account?.id)
                      .map((a) => (
                        <Pressable
                          key={a.id}
                          disabled={busyId === detail.id}
                          onPress={() => setDetailCounterpartyId(a.id)}
                        >
                          <Text variant="caption">{a.name}</Text>
                        </Pressable>
                      ))}
                  </View>
                </ScrollView>
                {detail.transferPairId ? (
                  <Text variant="caption" tone="muted">
                    Paired transfer — clearing Transfer to… unlinks both legs.
                  </Text>
                ) : null}
              </View>
              <View style={{ gap: 6 }}>
                <Text variant="caption" tone="muted">
                  Why (optional)
                </Text>
                <TextField
            size="compact"
                  value={detailWhy}
                  onChangeText={setDetailWhy}
                  placeholder="Short note"
                  multiline
                />
              </View>
            </ScrollView>
            {detail.plaidReviewReason ? (
              <Text variant="caption" tone="muted">Resolve this change in Connected banks before review.</Text>
            ) : detail.status === "pending" || detail.status === "inbox" ? (
              <Text variant="caption" tone="muted">
                {detail.status === "pending" ? "Review after this transaction posts." : "Save a category before marking this reviewed."}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable
                disabled={busyId === detail.id || detailDirty || !!detail.plaidReviewReason ||
                  (detail.status !== "categorized" && detail.status !== "cleared")}
                onPress={() => void onClear(detail)}
                style={{
                  opacity: detailDirty || detail.plaidReviewReason || detail.status === "pending" || detail.status === "inbox" ? 0.45 : 1,
                  flex: 1,
                  borderWidth: 1,
                  borderColor,
                  borderRadius: 10,
                  paddingVertical: 12,
                  alignItems: "center" }}
              >
                <Text variant="body" weight="medium">
                  {detail.status === "cleared" ? "Undo review" : "Mark reviewed"}
                </Text>
              </Pressable>
              <Pressable
                disabled={busyId === detail.id || !detailDirty}
                onPress={() => void onSaveClassify(detail)}
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor,
                  borderRadius: 10,
                  paddingVertical: 12,
                  alignItems: "center",
                  opacity: detailDirty ? 1 : 0.5 }}
              >
                <Text variant="body" weight="medium">
                  {busyId === detail.id ? "Saving…" : "Save"}
                </Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </View>
    </Modal>
  );

  const categoryPickerModal = (
    <Modal
      visible={categoryPickerOpen}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => setCategoryPickerOpen(false)}
    >
      <View
        style={{
          flex: 1,
          backgroundColor,
          paddingHorizontal: 16,
          paddingTop: 20,
          paddingBottom: 32 }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12 }}
        >
          <Text variant="body" weight="semibold" style={{ flex: 1 }}>
            Chart of accounts
          </Text>
          <Pressable onPress={() => setCategoryPickerOpen(false)} hitSlop={8}>
            <Text variant="secondary" weight="medium">
              Done
            </Text>
          </Pressable>
        </View>
        <TextField
            size="compact"
          value={categorySearch}
          onChangeText={setCategorySearch}
          placeholder="Search code or name"
          autoCapitalize="none"
        />
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
          <Pressable
            onPress={() => {
              setDetailCategoryId("");
              setCategoryPickerOpen(false);
            }}
          >
            <Text variant="body" weight="medium">
              Uncategorized
            </Text>
          </Pressable>
          {filteredCategoryGroups.map((g) => (
            <View key={g.id} style={{ gap: 6 }}>
              <Text
                variant="caption"
                weight="semibold"
                tone="muted"
>
                {g.name}
              </Text>
              {g.categories.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => {
                    setDetailCategoryId(c.id);
                    setCategoryPickerOpen(false);
                  }}
                >
                  <Text variant="body" weight="medium">
                    {c.code ? `${c.code} · ${c.name}` : c.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
          {filteredCategoryGroups.length === 0 ? (
            <Text variant="secondary" tone="muted">
              No matching categories.
            </Text>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );

  return (
    <>
      <SectionList
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior="automatic"
        style={[{ flex: 1, backgroundColor }, style]}
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          { paddingHorizontal: 16, paddingBottom: hubListContentBottom({ withFab: false }) },
          contentContainerStyle ]}
        ListHeaderComponent={
          <>
            {ListHeaderComponent}
            {effectiveFilters.spendOnly === "1" && (
              <Text variant="caption" tone="muted">Spend · posted USD activity only</Text>
            )}
            {filterBar}
            {transactionsQuery.data && transactionsQuery.isError && !offline && (
              <RetryBanner message="Transactions may be incomplete." onPress={() => void transactionsQuery.refetch()} />
            )}
          </>
        }
        ListEmptyComponent={
          invalidDates ? (
            <Text variant="secondary" tone="muted">Enter dates as YYYY-MM-DD, with the end after the start.</Text>
          ) : offline && !transactionsQuery.data ? (
            <ErrorState variant="offline" compact message="Reconnect to load transactions for these filters." />
          ) : loading ? (
            <ActivityIndicator />
          ) : showError ? (
            <RetryBanner
              message={queryErrorMessage(transactionsQuery.error, "Couldn’t load transactions.")}
              onPress={() => void transactionsQuery.refetch()}
            />
          ) : (
            <Text variant="secondary" tone="muted" className="py-4">
              {effectiveFilters.q ? "No matching transactions." : "No transactions for these filters."}
            </Text>
          )
        }
        ListFooterComponent={
          nextCursor && !offline ? (
            <Pressable
              onPress={loadMore}
              disabled={transactionsQuery.isFetchingNextPage}
              style={{ paddingVertical: 16, alignItems: "center" }}
            >
              {transactionsQuery.isFetchingNextPage ? (
                <ActivityIndicator />
              ) : (
                <Text variant="secondary" weight="medium">
                  Load more
                </Text>
              )}
            </Pressable>
          ) : undefined
        }
        renderSectionHeader={({ section }) => (
          <View
            style={{
              paddingTop: 12,
              paddingBottom: 6,
              backgroundColor }}
          >
            <Text
              variant="caption"
              weight="semibold"
              tone="muted"
>
              {section.title}
            </Text>
          </View>
        )}
        renderItem={renderTransactionItem}
        stickySectionHeadersEnabled
      />
      {detailModal}
      {categoryPickerModal}
    </>
  );
}
