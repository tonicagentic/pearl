import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import {
  fetchFinanceAccounts,
  fetchFinanceBills,
  fetchFinanceCategories,
  fetchUncleared,
  patchFinanceTransaction,
  reconcileFinanceAccount,
  runFinanceClassify,
  type UnclearedItem } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner } from "@/src/query-client";

type RuleSection = {
  key: string;
  title: string;
  sortOrder: number;
  rows: UnclearedItem[];
};

function groupByRule(items: UnclearedItem[]): RuleSection[] {
  const map = new Map<string, RuleSection>();
  for (const row of items) {
    const key = row.ruleMatch?.id ?? "__unmatched__";
    const title = row.ruleMatch?.name ?? "Unmatched";
    const sortOrder = row.ruleMatch?.sortOrder ?? Number.MAX_SAFE_INTEGER;
    const existing = map.get(key);
    if (existing) existing.rows.push(row);
    else map.set(key, { key, title, sortOrder, rows: [row] });
  }
  const sections = [...map.values()].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    if (a.key === "__unmatched__") return 1;
    if (b.key === "__unmatched__") return -1;
    return a.title.localeCompare(b.title);
  });
  for (const section of sections) {
    section.rows.sort((a, b) => {
      const aInbox = !a.category || a.category.slug === "uncategorized" ? 0 : 1;
      const bInbox = !b.category || b.category.slug === "uncategorized" ? 0 : 1;
      if (aInbox !== bInbox) return aInbox - bInbox;
      return b.date.localeCompare(a.date);
    });
  }
  return sections;
}

export function FinancesReconcilePanel({
  initialAccountId = "" }: {
  readonly initialAccountId?: string;
} = {}) {
  const { offline } = useNetworkStatus();
  const [accountId, setAccountId] = useState(initialAccountId);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [runningClassify, setRunningClassify] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const borderColor = useCSSVariable("--color-border") as string | undefined;

  useEffect(() => {
    if (initialAccountId) {
      setAccountId(initialAccountId);
      setSelected(new Set());
    }
  }, [initialAccountId]);

  const accountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts });
  const categoriesQuery = useQuery({
    queryKey: queryKeys.financesCategories,
    queryFn: fetchFinanceCategories });

  const effectiveAccountId =
    accountId ||
    accountsQuery.data?.accounts.find((a) => a.needsReconcile)?.id ||
    accountsQuery.data?.accounts[0]?.id ||
    "";

  const unclearedQuery = useQuery({
    queryKey: queryKeys.financesUncleared(effectiveAccountId),
    queryFn: () => fetchUncleared(effectiveAccountId),
    enabled: Boolean(effectiveAccountId) });
  const billsQuery = useQuery({
    queryKey: queryKeys.financesBills,
    queryFn: fetchFinanceBills,
    staleTime: 60_000 });

  const staleRef = useRef({
    accounts: false,
    categories: false,
    bills: false,
    uncleared: false });
  const {
    isStale: accountsStale,
    isFetching: accountsFetching,
    refetch: refetchAccounts } = accountsQuery;
  const {
    isStale: categoriesStale,
    isFetching: categoriesFetching,
    refetch: refetchCategories } = categoriesQuery;
  const {
    isStale: billsStale,
    isFetching: billsFetching,
    refetch: refetchBills } = billsQuery;
  const {
    isStale: unclearedStale,
    isFetching: unclearedFetching,
    refetch: refetchUncleared } = unclearedQuery;

  useEffect(() => {
    staleRef.current = {
      accounts: accountsStale && !accountsFetching,
      categories: categoriesStale && !categoriesFetching,
      bills: billsStale && !billsFetching,
      uncleared: unclearedStale && !unclearedFetching };
  }, [
    accountsStale,
    accountsFetching,
    categoriesStale,
    categoriesFetching,
    billsStale,
    billsFetching,
    unclearedStale,
    unclearedFetching ]);

  useFocusEffect(
    useCallback(() => {
      if (staleRef.current.accounts) void refetchAccounts();
      if (staleRef.current.categories) void refetchCategories();
      if (staleRef.current.bills) void refetchBills();
      if (effectiveAccountId && staleRef.current.uncleared) {
        void refetchUncleared();
      }
    }, [
      refetchAccounts,
      refetchCategories,
      refetchBills,
      refetchUncleared,
      effectiveAccountId ]),
  );

  const account = useMemo(
    () =>
      accountsQuery.data?.accounts.find((a) => a.id === effectiveAccountId) ??
      null,
    [accountsQuery.data, effectiveAccountId],
  );

  const categories = useMemo(
    () =>
      (categoriesQuery.data?.groups ?? []).flatMap((g) =>
        g.categories.map((c) => ({ ...c, groupName: g.name })),
      ),
    [categoriesQuery.data],
  );
  const bills = billsQuery.data?.bills ?? [];

  const items = unclearedQuery.data?.items ?? [];
  const sections = useMemo(() => groupByRule(items), [items]);

  const refresh = async () => {
    await Promise.all([accountsQuery.refetch(), unclearedQuery.refetch()]);
  };

  return (
    <View className="gap-0 pb-2">
      <Text variant="body" tone="muted" className="mb-3">
        Clear inbox and match the books. Run classify to apply bank rules, then
        mark categorized lines cleared.
      </Text>

      <Button
        label={runningClassify ? "Running…" : "Run classify"}
        loading={runningClassify}
        className="mb-3"
        onPress={() => {
          setRunningClassify(true);
          setError(null);
          setSummary(null);
          void runFinanceClassify()
            .then((result) => {
              setSummary(
                `Categorized ${result.categorize.appliedCount} of ${result.categorize.inboxCount} · bills ${result.billMatch?.matchedCount ?? 0} · transfers ${result.transfers?.pairedCount ?? 0} · cleared ${result.reconcile.clearedCount}`,
              );
              setSelected(new Set());
              return refresh();
            })
            .catch((err) =>
              setError(
                err instanceof Error ? err.message : "Could not run classify.",
              ),
            )
            .finally(() => setRunningClassify(false));
        }}
      />

      {summary ? (
        <Text variant="secondary" className="mb-3">
          {summary}
        </Text>
      ) : null}

      {(showQueryErrorBanner(
        offline,
        accountsQuery.error || unclearedQuery.error,
      ) ||
        error) && (
        <Text variant="body" className="mb-3 text-rose-600">
          {error ??
            queryErrorMessage(
              accountsQuery.error || unclearedQuery.error,
              "Could not load reconcile.",
            )}
        </Text>
      )}

      <View className="mb-4 gap-2 rounded-2xl border border-border p-4">
        <Text variant="label">Account</Text>
        {(accountsQuery.data?.accounts ?? []).map((a) => (
          <Pressable
            key={a.id}
            onPress={() => {
              setAccountId(a.id);
              setSelected(new Set());
            }}
            className="rounded-xl border border-border px-3 py-2"
          >
            <Text
              variant="body"
              weight={a.id === effectiveAccountId ? "medium" : "regular"}
            >
              {a.name}
              {a.needsReconcile ? ` (${a.unclearedCount})` : ""}
            </Text>
          </Pressable>
        ))}
        {account ? (
          <Text variant="caption" tone="muted">
            Statement {account.balanceLabel} · books {account.booksBalanceLabel}
          </Text>
        ) : null}
      </View>

      <View className="mb-3 flex-row flex-wrap gap-2">
        <Button
          label="Select categorized"
          variant="secondary"
          onPress={() =>
            setSelected(
              new Set(
                items
                  .filter(
                    (i) => i.category && i.category.slug !== "uncategorized",
                  )
                  .map((i) => i.id),
              ),
            )
          }
        />
        <Button
          label={`Clear selected (${selected.size})`}
          loading={busy}
          onPress={() => {
            if (!effectiveAccountId || selected.size === 0) return;
            setBusy(true);
            setError(null);
            void reconcileFinanceAccount(effectiveAccountId, [...selected])
              .then((result) => {
                const skipped = selected.size - result.updated;
                if (skipped > 0) {
                  setError(`Cleared ${result.updated}; skipped ${skipped}.`);
                }
                setSelected(new Set());
                return refresh();
              })
              .catch((err) =>
                setError(
                  err instanceof Error ? err.message : "Could not clear.",
                ),
              )
              .finally(() => setBusy(false));
          }}
        />
      </View>

      {unclearedQuery.isPending && !unclearedQuery.data ? (
        <ActivityIndicator color={mutedColor} />
      ) : items.length === 0 ? (
        <Text variant="body" tone="muted">
          No uncleared transactions.
        </Text>
      ) : (
        sections.map((section) => (
          <View key={section.key} className="mb-4">
            <Text
              variant="caption"
              weight="semibold"
              tone="muted"
              className="mb-2"
            >
              {section.title} ({section.rows.length})
            </Text>
            {section.rows.map((row) => {
              const inbox =
                !row.category || row.category.slug === "uncategorized";
              return (
                <View
                  key={row.id}
                  className="mb-3 gap-2 rounded-2xl border border-border p-3"
                >
                  <Pressable
                    onPress={() => {
                      if (inbox) return;
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (next.has(row.id)) next.delete(row.id);
                        else next.add(row.id);
                        return next;
                      });
                    }}
                  >
                    <Text variant="body" weight="medium">
                      {selected.has(row.id) ? "✓ " : ""}
                      {row.memo || "Untitled"}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {row.date.slice(0, 10)} · {row.amountLabel}
                      {row.contact?.name ? ` · Who ${row.contact.name}` : ""}
                      {row.merchant?.name ? ` · ${row.merchant.name}` : ""}
                      {inbox ? " · needs category" : ""}
                    </Text>
                  </Pressable>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View className="flex-row gap-2">
                      {categories.slice(0, 12).map((c) => (
                        <Pressable
                          key={c.id}
                          className="rounded-full border border-border px-3 py-1"
                          style={{ borderColor }}
                          onPress={() => {
                            setBusy(true);
                            void patchFinanceTransaction(row.id, {
                              categoryId: c.id })
                              .then(() => unclearedQuery.refetch())
                              .catch((err) =>
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : "Could not categorize.",
                                ),
                              )
                              .finally(() => setBusy(false));
                          }}
                        >
                          <Text variant="caption">{c.name}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                  {bills.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                    >
                      <View className="flex-row gap-2">
                        <Pressable
                          className="rounded-full border border-border px-3 py-1"
                          style={{ borderColor }}
                          onPress={() => {
                            setBusy(true);
                            void patchFinanceTransaction(row.id, {
                              billId: null })
                              .then(() => unclearedQuery.refetch())
                              .finally(() => setBusy(false));
                          }}
                        >
                          <Text variant="caption">No bill</Text>
                        </Pressable>
                        {bills.slice(0, 8).map((b) => (
                          <Pressable
                            key={b.id}
                            className="rounded-full border border-border px-3 py-1"
                            style={{
                              borderColor,
                              opacity:
                                (row.billId ?? row.bill?.id) === b.id
                                  ? 1
                                  : 0.7 }}
                            onPress={() => {
                              setBusy(true);
                              void patchFinanceTransaction(row.id, {
                                billId: b.id })
                                .then(() => unclearedQuery.refetch())
                                .catch((err) =>
                                  setError(
                                    err instanceof Error
                                      ? err.message
                                      : "Could not link bill.",
                                  ),
                                )
                                .finally(() => setBusy(false));
                            }}
                          >
                            <Text variant="caption">{b.name}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </ScrollView>
                  ) : null}
                </View>
              );
            })}
          </View>
        ))
      )}
    </View>
  );
}
