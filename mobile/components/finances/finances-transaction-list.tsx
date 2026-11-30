import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  SectionList,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { Text } from "@/components/ui/text";
import {
  fetchFinanceAccounts,
  fetchFinanceCategories,
  fetchFinanceMerchants,
  fetchFinancesTransactions,
  patchFinanceTransaction,
  type FinanceAccount,
  type FinanceMerchant,
  type FinancesTransaction,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

function moneyLabel(amount: number, amountLabel?: string) {
  if (amountLabel) return amountLabel;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(Math.abs(amount));
}

function dayKeyFromIso(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dayHeaderLabel(dayKey: string) {
  const [y, m, d] = dayKey.split("-").map(Number);
  if (!y || !m || !d) return dayKey;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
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
      return "Cleared";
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
  readonly q?: string;
};

/** Infinite transaction list — account picker, date sections, detail sheet. */
export function FinancesTransactionList({
  filters,
  onFiltersChange,
  ListHeaderComponent,
  contentContainerStyle,
  style,
}: {
  readonly filters: FinancesTxnListFilters;
  readonly onFiltersChange?: (next: FinancesTxnListFilters) => void;
  readonly ListHeaderComponent?: ReactElement;
  readonly contentContainerStyle?: StyleProp<ViewStyle>;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const { offline } = useNetworkStatus();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [localOverrides, setLocalOverrides] = useState<
    Record<string, Partial<FinancesTransaction>>
  >({});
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
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const cardColor = useCSSVariable("--color-card") as string | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;

  const effectiveFilters = useMemo(
    () => ({ ...filters, ...localOverridesFilters }),
    [filters, localOverridesFilters],
  );

  const isDrilldown = Boolean(
    filters.categoryId || filters.groupId || filters.groupName,
  );
  const showAccountPicker = !effectiveFilters.accountId && !isDrilldown;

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
        accountId: next.accountId,
      });
    },
    [onFiltersChange],
  );

  const accountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: 60_000,
    enabled: showAccountPicker || Boolean(effectiveFilters.accountId),
  });

  const categoriesQuery = useQuery({
    queryKey: queryKeys.financesCategories,
    queryFn: fetchFinanceCategories,
    staleTime: 60_000,
    enabled: !showAccountPicker || detail !== null,
  });

  const merchantsQuery = useQuery({
    queryKey: queryKeys.financesMerchants,
    queryFn: fetchFinanceMerchants,
    staleTime: 60_000,
    enabled: detail !== null,
  });

  useEffect(() => {
    setLocalOverridesFilters({});
  }, [
    filters.categoryId,
    filters.groupId,
    filters.groupName,
    filters.accountId,
    filters.from,
    filters.to,
    filters.q,
  ]);

  useEffect(() => {
    setSearchDraft(effectiveFilters.q ?? "");
  }, [effectiveFilters.q]);

  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === (effectiveFilters.q ?? "").trim()) return;
    const t = setTimeout(() => {
      pushFilters({
        ...effectiveFilters,
        ...(trimmed ? { q: trimmed } : { q: undefined }),
      });
    }, 250);
    return () => clearTimeout(t);
  }, [searchDraft, effectiveFilters, pushFilters]);

  useEffect(() => {
    if (!detail) {
      setCategoryPickerOpen(false);
      return;
    }
    setDetailCategoryId(detail.category?.id ?? "");
    setDetailMerchantId(detail.merchant?.id ?? "");
    setDetailBillId(detail.billId ?? detail.bill?.id ?? "");
    setDetailWhy(detail.why ?? "");
    setDetailCounterpartyId(detail.counterpartyAccount?.id ?? "");
    setCategorySearch("");
    setCategoryPickerOpen(false);
  }, [detail]);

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
      if (effectiveFilters.q) p.set("q", effectiveFilters.q);
      p.set("limit", "50");
      if (cursor) p.set("cursor", cursor);
      return p;
    },
    [effectiveFilters],
  );

  const paramsKey = buildParams().toString();

  const transactionsQuery = useInfiniteQuery({
    queryKey: queryKeys.financesTransactions(paramsKey),
    queryFn: ({ pageParam }) =>
      fetchFinancesTransactions(buildParams(pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 30_000,
    enabled: !showAccountPicker,
  });

  const items = useMemo(() => {
    const seen = new Set<string>();
    const merged: FinancesTransaction[] = [];
    for (const page of transactionsQuery.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push({ ...item, ...localOverrides[item.id] });
      }
    }
    return merged;
  }, [transactionsQuery.data?.pages, localOverrides]);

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
          data: [item],
        });
      } else {
        out[existing]!.data.push(item);
      }
    }
    return out;
  }, [items]);

  const categoryGroups = categoriesQuery.data?.groups ?? [];
  const merchants: FinanceMerchant[] = merchantsQuery.data?.merchants ?? [];
  const bills = useMemo(() => {
    for (const page of transactionsQuery.data?.pages ?? []) {
      if (page.filterOptions?.bills?.length) return page.filterOptions.bills;
    }
    return [] as Array<{ id: string; name: string; categoryId: string }>;
  }, [transactionsQuery.data?.pages]);
  const selectedCategory = useMemo(() => {
    for (const g of categoryGroups) {
      const hit = g.categories.find((c) => c.id === detailCategoryId);
      if (hit) return { ...hit, groupName: g.name };
    }
    return null;
  }, [categoryGroups, detailCategoryId]);

  const filteredCategoryGroups = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return categoryGroups;
    return categoryGroups
      .map((g) => ({
        ...g,
        categories: g.categories.filter((c) => {
          const hay = `${c.code ?? ""} ${c.name} ${g.name}`.toLowerCase();
          return hay.includes(q);
        }),
      }))
      .filter((g) => g.categories.length > 0);
  }, [categoryGroups, categorySearch]);

  const accounts = accountsQuery.data?.accounts ?? [];
  const selectedAccount =
    accounts.find((a) => a.id === effectiveFilters.accountId) ?? null;

  const nextCursor =
    transactionsQuery.data?.pages.at(-1)?.nextCursor ?? null;
  const loading =
    !showAccountPicker &&
    transactionsQuery.isPending &&
    transactionsQuery.data === undefined;
  const showError =
    showQueryErrorBanner(offline, transactionsQuery.error) &&
    items.length === 0;

  const loadMore = useCallback(() => {
    if (!nextCursor || transactionsQuery.isFetchingNextPage) return;
    void transactionsQuery.fetchNextPage();
  }, [nextCursor, transactionsQuery]);

  const selectAccount = (account: FinanceAccount) => {
    pushFilters({ ...effectiveFilters, accountId: account.id });
  };

  const clearAccount = () => {
    const next = { ...effectiveFilters };
    delete next.accountId;
    pushFilters(next);
  };

  const setDateFilter = (key: "from" | "to", value: string) => {
    pushFilters({
      ...effectiveFilters,
      ...(value ? { [key]: value } : { [key]: undefined }),
    });
  };

  const onClear = async (row: FinancesTransaction) => {
    setBusyId(row.id);
    try {
      const clear = row.status !== "cleared";
      await patchFinanceTransaction(row.id, { reconcile: clear });
      const patch: Partial<FinancesTransaction> = {
        status: clear ? "cleared" : row.category ? "categorized" : "inbox",
        reconciledAt: clear ? new Date().toISOString() : null,
      };
      setLocalOverrides((prev) => ({ ...prev, [row.id]: patch }));
      setDetail((prev) => (prev?.id === row.id ? { ...prev, ...patch } : prev));
    } finally {
      setBusyId(null);
    }
  };

  const onSaveClassify = async (row: FinancesTransaction) => {
    setBusyId(row.id);
    try {
      const result = await patchFinanceTransaction(row.id, {
        categoryId: detailCategoryId || null,
        merchantId: detailMerchantId || null,
        billId: detailBillId || null,
        why: detailWhy.trim() || null,
        counterpartyAccountId: detailCounterpartyId || null,
      });
      const patch: Partial<FinancesTransaction> = {
        type: result.item.type,
        category: result.item.category ?? null,
        merchant: result.item.merchant ?? null,
        billId: result.item.billId ?? null,
        bill: result.item.bill ?? null,
        counterpartyAccount: result.item.counterpartyAccount ?? null,
        why: result.item.why ?? null,
        status:
          row.status === "cleared"
            ? "cleared"
            : result.item.category
              ? "categorized"
              : "inbox",
      };
      setLocalOverrides((prev) => ({ ...prev, [row.id]: patch }));
      setDetail((prev) => (prev?.id === row.id ? { ...prev, ...patch } : prev));
      setDetailCategoryId(result.item.category?.id ?? "");
      setDetailMerchantId(result.item.merchant?.id ?? "");
      setDetailBillId(result.item.billId ?? result.item.bill?.id ?? "");
    } finally {
      setBusyId(null);
    }
  };

  const detailDirty =
    detail !== null &&
    (detailCategoryId !== (detail.category?.id ?? "") ||
      detailMerchantId !== (detail.merchant?.id ?? "") ||
      detailWhy.trim() !== (detail.why ?? "").trim() ||
      detailCounterpartyId !== (detail.counterpartyAccount?.id ?? ""));

  const filterBar = (
    <View style={{ gap: 10, paddingBottom: 8 }}>
      {!isDrilldown ? (
        <Pressable onPress={clearAccount} hitSlop={8}>
          <Text variant="secondary" weight="medium">
            ← Accounts
          </Text>
        </Pressable>
      ) : null}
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
      <TextInput
        value={searchDraft}
        onChangeText={setSearchDraft}
        placeholder="Search transactions"
        placeholderTextColor={mutedColor}
        style={{
          borderWidth: 1,
          borderColor,
          borderRadius: 8,
          paddingHorizontal: 12,
          paddingVertical: 10,
          color: foregroundColor,
          backgroundColor: cardColor ?? backgroundColor,
        }}
      />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="caption" tone="muted">
            From (YYYY-MM-DD)
          </Text>
          <TextInput
            value={effectiveFilters.from ?? ""}
            onChangeText={(v) => setDateFilter("from", v.trim())}
            placeholder="2026-01-01"
            placeholderTextColor={mutedColor}
            autoCapitalize="none"
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              color: foregroundColor,
            }}
          />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="caption" tone="muted">
            To (YYYY-MM-DD)
          </Text>
          <TextInput
            value={effectiveFilters.to ?? ""}
            onChangeText={(v) => setDateFilter("to", v.trim())}
            placeholder="2026-12-31"
            placeholderTextColor={mutedColor}
            autoCapitalize="none"
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              color: foregroundColor,
            }}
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
          paddingBottom: 32,
        }}
      >
        {detail ? (
          <>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 16,
              }}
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
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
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
                    color: amountColor(detail.amount, foregroundColor),
                  }}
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
                      style={{
                        borderWidth: 1,
                        borderColor,
                        borderRadius: 999,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        opacity: detailMerchantId ? 0.7 : 1,
                      }}
                    >
                      <Text variant="caption">No merchant</Text>
                    </Pressable>
                    {merchants.map((m) => (
                      <Pressable
                        key={m.id}
                        disabled={busyId === detail.id}
                        onPress={() => setDetailMerchantId(m.id)}
                        style={{
                          borderWidth: 1,
                          borderColor,
                          borderRadius: 999,
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          opacity: detailMerchantId === m.id ? 1 : 0.7,
                        }}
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
                  style={{
                    borderWidth: 1,
                    borderColor,
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 12,
                  }}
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
                      style={{
                        borderWidth: 1,
                        borderColor,
                        borderRadius: 999,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        opacity: detailBillId ? 0.7 : 1,
                      }}
                    >
                      <Text variant="caption">No bill</Text>
                    </Pressable>
                    {bills.map((b) => (
                      <Pressable
                        key={b.id}
                        disabled={busyId === detail.id}
                        onPress={() => setDetailBillId(b.id)}
                        style={{
                          borderWidth: 1,
                          borderColor,
                          borderRadius: 999,
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          opacity: detailBillId === b.id ? 1 : 0.7,
                        }}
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
                      style={{
                        borderWidth: 1,
                        borderColor,
                        borderRadius: 999,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        opacity: detailCounterpartyId ? 0.7 : 1,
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
                          onPress={() => setDetailCounterpartyId(a.id)}
                          style={{
                            borderWidth: 1,
                            borderColor,
                            borderRadius: 999,
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            opacity: detailCounterpartyId === a.id ? 1 : 0.7,
                          }}
                        >
                          <Text variant="caption">{a.name}</Text>
                        </Pressable>
                      ))}
                  </View>
                </ScrollView>
              </View>
              <View style={{ gap: 6 }}>
                <Text variant="caption" tone="muted">
                  Why (optional)
                </Text>
                <TextInput
                  value={detailWhy}
                  onChangeText={setDetailWhy}
                  placeholder="Short note"
                  placeholderTextColor={mutedColor}
                  multiline
                  style={{
                    borderWidth: 1,
                    borderColor,
                    borderRadius: 8,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    minHeight: 72,
                    color: foregroundColor,
                  }}
                />
              </View>
            </ScrollView>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable
                disabled={busyId === detail.id}
                onPress={() => void onClear(detail)}
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor,
                  borderRadius: 10,
                  paddingVertical: 12,
                  alignItems: "center",
                }}
              >
                <Text variant="body" weight="medium">
                  {detail.status === "cleared" ? "Uncleared" : "Clear"}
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
                  opacity: detailDirty ? 1 : 0.5,
                }}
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
          paddingBottom: 32,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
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
        <TextInput
          value={categorySearch}
          onChangeText={setCategorySearch}
          placeholder="Search code or name"
          placeholderTextColor={mutedColor}
          autoCapitalize="none"
          style={{
            borderWidth: 1,
            borderColor,
            borderRadius: 8,
            paddingHorizontal: 12,
            paddingVertical: 10,
            marginBottom: 12,
            color: foregroundColor,
          }}
        />
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
          <Pressable
            onPress={() => {
              setDetailCategoryId("");
              setCategoryPickerOpen(false);
            }}
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 12,
              opacity: detailCategoryId ? 0.75 : 1,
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
                style={{ textTransform: "uppercase", letterSpacing: 0.6 }}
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
                  style={{
                    borderWidth: 1,
                    borderColor,
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 12,
                    backgroundColor:
                      detailCategoryId === c.id ? cardColor : undefined,
                    opacity: detailCategoryId === c.id ? 1 : 0.85,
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

  if (showAccountPicker) {
    if (accountsQuery.isPending && !accountsQuery.data) {
      return (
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
      );
    }
    if (showQueryErrorBanner(offline, accountsQuery.error) && !accountsQuery.data) {
      return (
        <View style={{ padding: 16, backgroundColor }}>
          <Pressable onPress={() => void accountsQuery.refetch()}>
            <Text variant="secondary" style={{ color: mutedColor }}>
              {queryErrorMessage(
                accountsQuery.error,
                "Failed to load accounts.",
              )}
            </Text>
          </Pressable>
        </View>
      );
    }
    return (
      <ScrollView
        style={[{ flex: 1, backgroundColor }, style]}
        contentContainerStyle={[
          { paddingHorizontal: 16, paddingBottom: 32, gap: 10 },
          contentContainerStyle,
        ]}
      >
        {ListHeaderComponent}
        <Text variant="body" weight="semibold" style={{ marginTop: 8 }}>
          Accounts
        </Text>
        <Text variant="secondary" tone="muted" style={{ marginBottom: 4 }}>
          Choose an account to view its register.
        </Text>
        {accounts.length === 0 ? (
          <Text variant="secondary" tone="muted">
            No linked accounts yet. Connect a bank under Settings → Money.
          </Text>
        ) : (
          accounts.map((account) => (
            <Pressable
              key={account.id}
              onPress={() => selectAccount(account)}
              style={{
                borderWidth: 1,
                borderColor,
                borderRadius: 12,
                paddingHorizontal: 14,
                paddingVertical: 14,
                backgroundColor: cardColor ?? backgroundColor,
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="body" weight="medium" numberOfLines={1}>
                  {account.name}
                </Text>
                <Text variant="secondary" tone="muted" numberOfLines={1}>
                  {account.institutionName ?? account.sourceLabel}
                  {account.entityName ? ` · ${account.entityName}` : ""}
                </Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text variant="body" weight="semibold">
                  {account.balanceLabel}
                </Text>
                <Text variant="caption" tone="muted">
                  Bal
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>
    );
  }

  if (loading) {
    return (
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
    );
  }

  if (showError) {
    return (
      <View style={{ padding: 16, backgroundColor }}>
        <Pressable onPress={() => void transactionsQuery.refetch()}>
          <Text variant="secondary" style={{ color: mutedColor }}>
            {queryErrorMessage(
              transactionsQuery.error,
              "Failed to load transactions.",
            )}
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <>
      <SectionList
        style={[{ flex: 1, backgroundColor }, style]}
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          { paddingHorizontal: 16, paddingBottom: 32 },
          contentContainerStyle,
        ]}
        ListHeaderComponent={
          <>
            {ListHeaderComponent}
            {filterBar}
          </>
        }
        ListEmptyComponent={
          <View style={{ paddingVertical: 16 }}>
            <Text variant="secondary" tone="muted">
              No transactions in this filter.
            </Text>
          </View>
        }
        ListFooterComponent={
          nextCursor ? (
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
              backgroundColor,
            }}
          >
            <Text
              variant="caption"
              weight="semibold"
              tone="muted"
              style={{ textTransform: "uppercase", letterSpacing: 0.6 }}
            >
              {section.title}
            </Text>
          </View>
        )}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => setDetail(item)}
            style={{
              paddingVertical: 12,
              borderBottomWidth: 1,
              borderBottomColor: borderColor,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="body" weight="medium" numberOfLines={1}>
                {item.memo?.trim() || "Untitled"}
              </Text>
              <Text variant="secondary" tone="muted" numberOfLines={1}>
                {item.counterpartyAccount?.name
                  ? `Transfer → ${item.counterpartyAccount.name}`
                  : item.merchant?.name
                    ? `Merchant ${item.merchant.name}`
                    : item.status
                      ? statusLabel(item.status)
                      : ""}
                {!item.counterpartyAccount?.name && item.category?.name
                  ? ` · What ${
                      item.category.code
                        ? `${item.category.code} ${item.category.name}`
                        : item.category.name
                    }`
                  : ""}
                {!effectiveFilters.accountId && item.account?.name
                  ? ` · ${item.account.name}`
                  : ""}
              </Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text
                variant="body"
                weight="medium"
                style={{ color: amountColor(item.amount, foregroundColor) }}
              >
                {moneyLabel(item.amount, item.amountLabel)}
              </Text>
              {effectiveFilters.accountId && item.balanceAfterLabel ? (
                <Text variant="caption" tone="muted">
                  Bal {item.balanceAfterLabel}
                </Text>
              ) : null}
            </View>
            <Text variant="secondary" tone="muted">
              ›
            </Text>
          </Pressable>
        )}
        stickySectionHeadersEnabled
      />
      {detailModal}
      {categoryPickerModal}
    </>
  );
}
