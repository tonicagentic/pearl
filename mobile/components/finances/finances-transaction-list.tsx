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
  useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { TextField } from "@/components/ui/text-field";
import { Icon } from "@/components/ui/icon";
import { ChevronRightIcon } from "@/components/ui/icons";
import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { ManualTransaction } from "./manual-transaction";
import {
  fetchFinanceAccounts,
  fetchFinanceCategories,
  fetchFinanceMerchants,
  fetchFinancesTransactions,
  patchFinanceTransaction,
  reviewFinanceTransaction,
  type FinanceMerchant,
  type FinancesTransaction } from "@/src/finances-client";
import { HttpError } from "@/src/http";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { isTransferCategory, stillInRegister } from "@/lib/finance/transaction-edit";
import { reviewBlocker } from "@/lib/finance/transaction-status";
import { formatPlaidFreshnessLabel } from "@/lib/finance/plaid-freshness";
import { validBillDate } from "@/lib/finance/report-policy";
import { patchFinanceRegisters, useFinanceQuery as useQuery, useFinanceRegister, useFinanceState } from "@/src/offline/finance-query";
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
  const { ready, pending, offline } = useFinanceState();
  const [adding, setAdding] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FinancesTransaction | null>(null);
  const [detailCategoryId, setDetailCategoryId] = useState("");
  const [detailMerchantId, setDetailMerchantId] = useState("");
  const [detailBillId, setDetailBillId] = useState("");
  const [detailWhy, setDetailWhy] = useState("");
  const [detailCounterpartyId, setDetailCounterpartyId] = useState("");
  const [learnMerchant, setLearnMerchant] = useState(false);
  const [saveConflict, setConflict] = useState("");
  const [notice, setNotice] = useState("");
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
    enabled: adding || detail !== null || Boolean(effectiveFilters.accountId) });

  const categoriesQuery = useQuery({
    queryKey: queryKeys.financesCategories,
    queryFn: fetchFinanceCategories,
    staleTime: 60_000,
    enabled: adding || detail !== null });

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
    setCorrecting(false);
    setLearnMerchant(false);
    setConflict("");
    setNotice("");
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
    enabled: !invalidDates && !offline && !pending,
    queryFn: ({ pageParam }) =>
      fetchFinancesTransactions(buildParams(pageParam), {
        includeMeta: pageParam == null,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 30_000,
  });
  const local = useFinanceRegister(paramsKey, invalidDates ? undefined : transactionsQuery);
  const freshness = transactionsQuery.data?.pages[0]?.freshness;
  const bankNotice = !local && freshness?.staleItemCount
    ? formatPlaidFreshnessLabel(freshness, { formatDistance: date => date.toLocaleDateString() })
    : null;

  const items = useMemo(() => {
    if (invalidDates) return [];
    if (local) return local.items;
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
  }, [invalidDates, local, transactionsQuery.data?.pages]);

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
    if (local?.filterOptions?.bills) return local.filterOptions.bills;
    for (const page of transactionsQuery.data?.pages ?? []) {
      if (page.filterOptions?.bills?.length) return page.filterOptions.bills;
    }
    return [] as { id: string; name: string; categoryId: string }[];
  }, [local, transactionsQuery.data?.pages]);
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
    local ? null : transactionsQuery.data?.pages.at(-1)?.nextCursor ?? null;
  const loading =
    !local && transactionsQuery.isPending &&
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

  const detailDirty =
    detail !== null &&
    (detailCategoryId !== (detail.category?.id ?? "") ||
      detailMerchantId !== (detail.merchant?.id ?? "") ||
      detailBillId !== (detail.billId ?? detail.bill?.id ?? "") ||
      detailWhy.trim() !== (detail.why ?? "").trim() ||
      detailCounterpartyId !== (detail.counterpartyAccount?.id ?? ""));
  const canLearn = Boolean(detail && selectedCategory && detailCategoryId !== detail.category?.id &&
    selectedCategory.slug !== "uncategorized" && !isTransferCategory(selectedCategory.slug) &&
    !detailCounterpartyId && (detailMerchantId || (!detail.merchant && detail.memo?.trim())));
  const conflict = saveConflict || (detail?.localPending && !pending
    ? "Sync finished while this entry was open. Reopen the latest version before editing." : "");
  const syncReason = offline ? "Reconnect to review or change merchant defaults."
    : pending ? "Wait for changes to sync before reviewing or setting a default."
    : transactionsQuery.isError ? "Refresh the register before reviewing or setting a default."
    : local ? "Refreshing transactions…"
    : !detail?.revision ? "Reopen this transaction after refreshing."
    : null;
  const reviewReason = conflict || syncReason || (correcting ? "Finish correcting the entry first."
    : detailDirty ? "Save changes before reviewing."
    : detail && detail.status !== "cleared" ? reviewBlocker({
      pending: Boolean(detail.pending || detail.status === "pending"),
      plaidReviewReason: detail.plaidReviewReason,
      categoryId: detail.status === "inbox" ? null : detail.category?.id ?? null,
      categorySlug: detail.category?.slug ?? null,
      uncategorizedId: null,
    }) : null);
  const saveBlocked = Boolean(correcting || busyId || conflict || !detailDirty ||
    (offline && !ready) || (learnMerchant && canLearn && syncReason) ||
    (!detail?.revision && !detail?.localPending));

  const handleEditError = (cause: unknown, title: string) => {
    if (cause instanceof HttpError && cause.status === 409) {
      setConflict(cause.message);
      void invalidateFinanceQueries(queryClient);
    } else {
      Alert.alert(title, queryErrorMessage(cause, "Refresh this transaction and try again."));
    }
  };

  const applyConfirmed = (row: FinancesTransaction, item: FinancesTransaction) => {
    const updated = { ...row, ...item, amountLabel: row.amountLabel ?? item.amountLabel };
    patchFinanceRegisters(queryClient, item);
    openDetail(updated);
    setNotice(stillInRegister(updated, new URLSearchParams(paramsKey))
      ? "Saved." : "Saved. This transaction no longer matches these filters.");
    void invalidateFinanceQueries(queryClient);
  };

  const onClear = async (row: FinancesTransaction) => {
    if (reviewReason || busyId) return;
    const clear = row.status !== "cleared";
    setBusyId(row.id);
    try {
      const { item } = await reviewFinanceTransaction(row.id, clear, row);
      applyConfirmed(row, item);
    } catch (cause) {
      handleEditError(cause, "Review not saved");
    } finally {
      setBusyId(null);
    }
  };

  const onSaveClassify = async (row: FinancesTransaction) => {
    if (saveBlocked) return;
    // Never replay a stale copy of every field for a single offline edit.
    const payload = {
      ...(detailCategoryId !== (row.category?.id ?? "") && { categoryId: detailCategoryId || null }),
      ...(detailMerchantId !== (row.merchant?.id ?? "") && { merchantId: detailMerchantId || null }),
      ...(detailBillId !== (row.billId ?? row.bill?.id ?? "") && { billId: detailBillId || null }),
      ...(detailWhy.trim() !== (row.why ?? "").trim() && { why: detailWhy.trim() || null }),
      ...(canLearn && learnMerchant && { learnMerchant: true }),
      ...(detailCounterpartyId !== (row.counterpartyAccount?.id ?? "") &&
        { counterpartyAccountId: detailCounterpartyId || null }),
    };

    setBusyId(row.id);
    try {
      const result = await patchFinanceTransaction(row.id, payload, row);
      if (result.item.localPending) {
        // Never put the projection in a server cache. Discarding a conflict
        // must restore the original row, including its filter membership.
        setDetail(null);
      } else applyConfirmed(row, result.item);
    } catch (cause) {
      handleEditError(cause, "Changes not saved");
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
            {item.localPending ? "Waiting to sync · " : ""}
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
              Est. balance {item.balanceAfterLabel}
            </Text>
          ) : null}
        </View>
        <Icon as={ChevronRightIcon} size={16} className="text-muted-foreground" />
      </Pressable>
    ),
    [borderColor, foregroundColor, hasAccountFilter, openDetail],
  );

  const filterBar = (
    <View style={{ gap: 10, paddingBottom: 8 }}>
      {transactionsQuery.data || local ? <OfflineBanner compact /> : null}
      {bankNotice ? <Text variant="caption" tone="muted">{bankNotice}</Text> : null}
      {local && !offline && !pending && !transactionsQuery.isError ?
        <Text variant="caption" tone="muted">Refreshing saved transactions…</Text> : null}
      {ready && onFiltersChange && (adding ? (
        <ManualTransaction accounts={accounts} groups={categoryGroups} initialAccount={effectiveFilters.accountId}
          onDone={() => setAdding(false)} />
      ) : <Button label="Add transaction" variant="secondary" onPress={() => setAdding(true)} />)}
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

  const detailContent = (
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
                disabled={Boolean(busyId)}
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
                    Estimated balance {detail.balanceAfterLabel}
                  </Text>
                ) : null}
              </View>
              <View>
                <Text variant="caption" tone="muted">
                  Status
                </Text>
                <Text variant="body">{statusLabel(detail.status)}</Text>
              </View>
              {ready && detail.manual && !detail.pending && !detail.plaidReviewReason && !detail.reconciledAt && !detail.transferPairId &&
                !detail.counterpartyAccount && ["income", "expense"].includes(detail.type) &&
                (correcting ? <ManualTransaction row={detail} accounts={accounts} groups={categoryGroups} onDone={() => setDetail(null)} />
                  : <Button label="Correct or delete entry" variant="secondary" onPress={() => setCorrecting(true)} />)}
              <View style={{ gap: 8 }}>
                <Text variant="caption" tone="muted">
                  Merchant · {merchants.find(m => m.id === detailMerchantId)?.name ?? (detailMerchantId ? detail.merchant?.name : "None")}
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Pressable
                      disabled={busyId === detail.id}
                      onPress={() => { setDetailMerchantId(""); setLearnMerchant(false); }}
                    >
                      <Text variant="caption">No merchant</Text>
                    </Pressable>
                    {merchants.map((m) => (
                      <Pressable
                        key={m.id}
                        disabled={busyId === detail.id}
                        onPress={() => { setDetailMerchantId(m.id); setLearnMerchant(false); }}
                      >
                        <Text variant="caption">{m.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              </View>
              <View style={{ gap: 8 }}>
                <Text variant="caption" tone="muted">
                  Category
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
                      : detailCategoryId ? detail.category?.name : "Uncategorized"}
                  </Text>
                  {selectedCategory ? (
                    <Text variant="caption" tone="muted">
                      {selectedCategory.groupName}
                    </Text>
                  ) : null}
                </Pressable>
              </View>
              {canLearn && (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: learnMerchant, disabled: Boolean(syncReason || busyId) && !learnMerchant }}
                  disabled={Boolean(busyId || (syncReason && !learnMerchant))}
                  onPress={() => setLearnMerchant(value => !value)}
                  style={{ paddingVertical: 6 }}
                >
                  <Text variant="secondary" tone={syncReason ? "muted" : "default"}>
                    {learnMerchant ? "☑" : "☐"} Also set this as the default for future purchases from {merchants.find(m => m.id === detailMerchantId)?.name ?? detail.memo}.
                  </Text>
                </Pressable>
              )}
              <View style={{ gap: 8 }}>
                <Text variant="caption" tone="muted">
                  Bill · {bills.find(b => b.id === detailBillId)?.name ?? (detailBillId ? detail.bill?.name : "None")}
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
                  Transfer to · {accounts.find(a => a.id === detailCounterpartyId)?.name ?? (detailCounterpartyId ? detail.counterpartyAccount?.name : "None")}
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Pressable
                      disabled={busyId === detail.id}
                      onPress={() => {
                        if (detailCounterpartyId) setDetailCategoryId("");
                        setDetailCounterpartyId("");
                        setLearnMerchant(false);
                      }}
                    >
                      <Text variant="caption">Not a transfer</Text>
                    </Pressable>
                    {accounts
                      .filter((a) => a.id !== detail.account?.id)
                      .map((a) => (
                        <Pressable
                          key={a.id}
                          disabled={busyId === detail.id}
                          onPress={() => {
                            if (a.id === detailCounterpartyId) return;
                            setDetailCounterpartyId(a.id);
                            setLearnMerchant(false);
                            const slug = a.type === "credit" ? "credit-card-payments" : "transfers";
                            setDetailCategoryId(categoryGroups.flatMap(g => g.categories).find(c => c.slug === slug)?.id ?? "");
                          }}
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
                  editable={!busyId}
                  onChangeText={setDetailWhy}
                  placeholder="Short note"
                  multiline
                />
              </View>
            </ScrollView>
            {pending && <OfflineBanner compact />}
            {notice && !detailDirty && !conflict && !detail.localPending ? <Text variant="caption" tone="muted">{notice}</Text> : null}
            <Text variant="caption" tone={conflict ? "destructive" : "muted"}>
              {offline && !ready ? "Reconnect to edit or review. This register isn’t downloaded."
                : reviewReason || "Review does not verify a bank statement."}
            </Text>
            {conflict ? (
              <Button label="Discard draft and reload" variant="secondary" disabled={offline}
                onPress={() => { setDetail(null); void transactionsQuery.refetch(); }} />
            ) : null}
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable
                disabled={Boolean(busyId || reviewReason)}
                onPress={() => void onClear(detail)}
                style={{
                  opacity: busyId || reviewReason ? 0.45 : 1,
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
                disabled={saveBlocked}
                onPress={() => void onSaveClassify(detail)}
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor,
                  borderRadius: 10,
                  paddingVertical: 12,
                  alignItems: "center",
                  opacity: saveBlocked ? 0.5 : 1 }}
              >
                <Text variant="body" weight="medium">
                  {busyId === detail.id ? "Saving…" : canLearn && learnMerchant ? "Save and set default"
                    : offline ? "Queue edit" : "Save transaction"}
                </Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </View>
  );

  const categoryPicker = (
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
              setDetailCounterpartyId("");
              setLearnMerchant(false);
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
                    if (!isTransferCategory(c.slug)) setDetailCounterpartyId("");
                    setLearnMerchant(false);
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
            {(transactionsQuery.data || local) && transactionsQuery.isError && !offline && (
              <RetryBanner message="Transactions may be incomplete." onPress={() => void transactionsQuery.refetch()} />
            )}
          </>
        }
        ListEmptyComponent={
          invalidDates ? (
            <Text variant="secondary" tone="muted">Enter dates as YYYY-MM-DD, with the end after the start.</Text>
          ) : offline && !local && !transactionsQuery.data ? (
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
      <Modal
        visible={detail !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => {
          if (busyId) return;
          if (categoryPickerOpen) setCategoryPickerOpen(false);
          else setDetail(null);
        }}
      >
        {categoryPickerOpen ? categoryPicker : detailContent}
      </Modal>
    </>
  );
}
