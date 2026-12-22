import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceRegister, useFinanceState } from "@/src/offline/finance-query";
import { saveFinance } from "@/src/offline/finance";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { reviewBlocker } from "@/lib/finance/transaction-status";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import {
  fetchFinanceAccounts,
  fetchFinanceBills,
  fetchFinanceCategories,
  fetchUncleared,
  patchFinanceTransaction,
  reconcileFinanceAccount,
  runFinanceClassify,
  type UnclearedItem,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { queryKeys } from "@/src/query-client";
import { StatementPanel } from "./statement-panel";
import { FinanceAutomationReview } from "./finance-automation-review";

function blocker(row: UnclearedItem) {
  return reviewBlocker({
    pending: false, // The review endpoint excludes pending transactions.
    plaidReviewReason: row.plaidReviewReason,
    categoryId: row.category?.id ?? null,
    categorySlug: row.category?.slug ?? null,
    groupKind: row.category?.groupKind,
    uncategorizedId: null,
  });
}

function groupByRule(items: UnclearedItem[]) {
  const groups = new Map<string, { title: string; order: number; rows: UnclearedItem[] }>();
  for (const row of items) {
    const key = row.ruleMatch?.id ?? "__unmatched__";
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, {
      title: row.ruleMatch?.name ?? "No matching rule",
      order: row.ruleMatch?.sortOrder ?? Number.MAX_SAFE_INTEGER,
      rows: [row],
    });
  }
  return [...groups.entries()].sort(([, a], [, b]) => a.order - b.order)
    .map(([key, group]) => ({
      ...group, key,
      rows: group.rows.sort((a, b) => Number(!blocker(a)) - Number(!blocker(b))),
    }));
}

type Choice = { id: string; label: string };
function Choices({ options, disabled, choose }: {
  options: Choice[];
  disabled: boolean;
  choose: (id: string) => void;
}) {
  const [text, setText] = useState("");
  const visible = options.filter((o) => o.label.toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <View className="gap-1">
      <TextInput
        accessibilityLabel="Filter choices"
        placeholder="Search"
        className="min-h-11 rounded-xl border border-border px-3 text-foreground"
        value={text}
        autoCorrect={false}
        onChangeText={setText}
      />
      {!visible.length && <Text variant="secondary">No matches.</Text>}
      {visible.map((option) => (
        <Pressable
          key={option.id}
          accessibilityRole="button"
          className="min-h-11 justify-center border-b border-border px-1"
          disabled={disabled}
          onPress={() => choose(option.id)}
        >
          <Text>{option.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function ReviewQueue({ accountId }: { accountId: string }) {
  const { offline } = useNetworkStatus();
  const { ready, pending } = useFinanceState();
  const local = useFinanceRegister(`accountId=${encodeURIComponent(accountId)}`);
  const client = useQueryClient();
  const [selected, setSelected] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [skipDetails, setSkipDetails] = useState("");
  const [showSkipped, setShowSkipped] = useState(false);
  const [error, setError] = useState("");
  const [picker, setPicker] = useState<{ row: string; kind: "category" | "bill" } | null>(null);
  const categories = useQuery({ queryKey: queryKeys.financesCategories, queryFn: fetchFinanceCategories });
  const bills = useQuery({ queryKey: queryKeys.financesBills, queryFn: fetchFinanceBills });
  const queue = useInfiniteQuery({
    enabled: !offline,
    queryKey: [...queryKeys.financesUncleared(accountId), "pages"],
    queryFn: ({ pageParam }) => fetchUncleared(accountId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  useFocusEffect(useCallback(() => {
    if (!offline) void client.refetchQueries({ queryKey: queryKeys.financesUncleared(accountId), stale: true });
  }, [accountId, client, offline]));
  const items = useMemo(() => {
    if (local) return local.items.filter(r => !r.pending && !r.reconciledAt).map((row): UnclearedItem => ({
      ...row, amountLabel: row.amountLabel ?? String(row.amount),
      category: row.category ? { ...row.category, slug: row.category.slug ?? "" } : null,
    }));
    const byId = new Map<string, UnclearedItem>();
    for (const page of queue.data?.pages ?? []) {
      for (const row of page.items) byId.set(row.id, row);
    }
    return [...byId.values()];
  }, [queue.data, local]);
  const groups = useMemo(() => groupByRule(items), [items]);
  const eligible = items.filter((row) => !blocker(row));
  const selectedIds = eligible.filter((i) => selected.has(i.id)).map((i) => i.id);
  const total = local ? items.length : queue.data?.pages[0]?.total ?? 0;
  const blocked = offline || pending || busy || queue.isFetching;
  const manualBlocked = (offline && !ready) || busy || queue.isFetching;
  const queryError = queue.error || categories.error || bills.error;
  const categoryOptions = (categories.data?.groups ?? []).flatMap((g) =>
    g.categories.map((c) => ({ id: c.id, label: `${g.name} · ${c.name}` })),
  );
  const billOptions = [
    { id: "", label: "No bill" },
    ...(bills.data?.bills ?? []).map((b) => ({
      id: b.id, label: `${b.name} · ${b.amountLabel} · ${b.cadence}${b.isActive ? "" : " · inactive"}`,
    })),
  ];

  async function write(operation: () => Promise<string>, manual = false) {
    if (manual ? manualBlocked : blocked) return;
    setBusy(true);
    setMessage("");
    setSkipDetails("");
    setShowSkipped(false);
    setError("");
    try {
      setMessage(await operation());
      setPicker(null);
      await invalidateFinanceQueries(client);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save review. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function review() {
    void write(async () => {
      const { updated, skipped, reasons, skippedRows } = await reconcileFinanceAccount(accountId, selectedIds);
      setSelected(new Set());
      if (skippedRows?.length) {
        // Use the selection as it appeared before refresh removes changed rows.
        const byId = new Map(items.map(row => [row.id, row]));
        setSkipDetails(skippedRows.map(({ id, reason }) => {
          const row = byId.get(id);
          return row ? `${row.date.slice(0, 10)} · ${row.memo || "Untitled"} · ${row.amountLabel}\n${reason}` : reason;
        }).join("\n\n"));
      }
      const detail = Object.entries(reasons ?? {}).map(([reason, count]) => `${count} · ${reason}`).join("\n");
      return `Reviewed ${updated}.` + (skipped
        ? ` Skipped ${skipped}.\n${detail || "Refresh to check changed entries."}`
        : "");
    });
  }

  function classify() {
    void write(async () => {
      const result = await runFinanceClassify();
      setSelected(new Set());
      return `Across accounts: categorized ${result.categorize.appliedCount} of ${result.categorize.inboxCount} · bills ${result.billMatch?.matchedCount ?? 0} · transfers ${result.transfers?.pairedCount ?? 0} · reviewed ${result.reconcile.clearedCount}.`;
    });
  }

  return (
    <View className="gap-3">
      <Text tone="muted">Review posted transactions and assign categories or bills. Pending items wait until they post. Review never verifies a statement.</Text>
      <Button label="Run classify across accounts" variant="secondary" disabled={blocked} onPress={classify} />
      {message ? <Text>{message}</Text> : null}
      {skipDetails ? (
        <Button label={showSkipped ? "Hide skipped transactions" : "Show skipped transactions"}
          size="sm" variant="quiet" onPress={() => setShowSkipped(value => !value)} />
      ) : null}
      {showSkipped && <Text variant="secondary">{skipDetails}</Text>}
      {(error || queryError) && <Text tone="destructive">{error || queryError?.message}</Text>}
      {(offline || pending) && <Text tone="muted">You can edit categories and bills. Connect and sync before marking entries reviewed.</Text>}
      {queryError && <Button label="Retry" variant="secondary" disabled={offline || busy} onPress={() => void invalidateFinanceQueries(client)} />}
      {(busy || (queue.isFetching && !queue.data)) && <ActivityIndicator />}
      {queue.data && items.length === 0 && !queue.error && !offline && <Text>No posted transactions awaiting review.</Text>}
      {items.length > 0 && (
        <>
          <Text variant="secondary">Showing {items.length} of {total} · {eligible.length} ready for review</Text>
          <View className="flex-row flex-wrap gap-2">
            <Button
              label="Select ready transactions"
              variant="secondary"
              size="sm"
              disabled={blocked || !eligible.length}
              onPress={() => setSelected(new Set(eligible.map((i) => i.id)))}
            />
            {selectedIds.length > 0 && (
              <Button label="Deselect all" variant="quiet" size="sm" disabled={busy} onPress={() => setSelected(new Set())} />
            )}
          </View>
          <Button label={`Mark reviewed (${selectedIds.length})`} disabled={blocked || !selectedIds.length} onPress={review} />
        </>
      )}
      {groups.map((section) => (
        <View key={section.key} className="gap-2">
          <Text variant="secondary" weight="medium">{section.title} ({section.rows.length})</Text>
          {section.rows.map((row) => {
            const reason = blocker(row);
            const canReview = !reason;
            const checked = canReview && selected.has(row.id);
            const open = picker?.row === row.id ? picker.kind : null;
            return (
              <View key={row.id} className="gap-2 rounded-2xl border border-border p-3">
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked, disabled: !canReview || blocked }}
                  disabled={!canReview || blocked}
                  onPress={() => setSelected((previous) => {
                    const next = new Set(previous);
                    if (checked) next.delete(row.id);
                    else next.add(row.id);
                    return next;
                  })}
                >
                  <Text weight="medium">{checked ? "✓ " : ""}{row.memo || "Untitled"}</Text>
                  <Text variant="secondary" tone="muted">
                    {row.date.slice(0, 10)} · {row.amountLabel}
                    {row.contact?.name ? ` · ${row.contact.name}` : ""}
                    {row.merchant?.name ? ` · ${row.merchant.name}` : ""}
                  </Text>
                  {reason && <Text variant="secondary">{reason}</Text>}
                </Pressable>
                <View className="flex-row flex-wrap gap-2">
                  <Button
                    label={open === "category" ? "Hide categories" : row.category?.name ?? "Choose category"}
                    variant="secondary"
                    size="sm"
                    disabled={manualBlocked || !categories.data}
                    onPress={() => setPicker(open === "category" ? null : { row: row.id, kind: "category" })}
                  />
                  <Button
                    label={open === "bill" ? "Hide bills" : row.bill?.name ?? "Link bill"}
                    variant="secondary"
                    size="sm"
                    disabled={manualBlocked || !bills.data}
                    onPress={() => setPicker(open === "bill" ? null : { row: row.id, kind: "bill" })}
                  />
                </View>
                {open && (
                  <Choices
                    key={open}
                    options={open === "category" ? categoryOptions : billOptions}
                    disabled={manualBlocked}
                    choose={(id) => void write(async () => {
                      const fields = open === "category" ? { categoryId: id } : { billId: id || null };
                      if (ready) saveFinance("transaction.patch", fields, row.id);
                      else await patchFinanceTransaction(row.id, fields);
                      return open === "category" ? "Category saved." : id ? "Bill linked." : "Bill unlinked.";
                    }, true)}
                  />
                )}
              </View>
            );
          })}
        </View>
      ))}
      {!local && queue.hasNextPage && (
        <Button label={`Load more (${items.length} of ${total})`} variant="secondary" loading={queue.isFetchingNextPage} disabled={blocked} onPress={() => void queue.fetchNextPage()} />
      )}
    </View>
  );
}

export function FinancesReconcilePanel({ initialAccountId = "" }: { readonly initialAccountId?: string } = {}) {
  const { offline } = useNetworkStatus();
  const accounts = useQuery({ queryKey: queryKeys.financesAccounts, queryFn: fetchFinanceAccounts });
  const rows = accounts.data && [
    ...accounts.data.accounts,
    ...(accounts.data.archivedAccounts ?? []).map(a => ({ ...a, unclearedCount: null })),
  ];
  return (
    <View className="gap-3 pb-2">
      <FinanceAutomationReview />
      {accounts.error && (
        <>
          <Text tone="destructive">{accounts.error.message}</Text>
          <Button label="Retry accounts" variant="secondary" disabled={offline} onPress={() => void accounts.refetch()} />
        </>
      )}
      {accounts.isFetching && !rows && <ActivityIndicator />}
      {!offline && !accounts.error && rows?.length === 0 && <Text>No accounts available.</Text>}
      {offline && !rows && <Text>Reconnect to load accounts.</Text>}
      {rows && rows.length > 0 && <AccountReview key={initialAccountId} rows={rows} initialAccountId={initialAccountId} />}
    </View>
  );
}

type ReviewAccount = { id: string; name: string; entityName: string; unclearedCount: number | null };

function AccountReview({ rows, initialAccountId }: { rows: ReviewAccount[]; initialAccountId: string }) {
  const [accountId, setAccountId] = useState(() =>
    initialAccountId || (rows.find((a) => (a.unclearedCount ?? 0) > 0)?.id ?? rows[0].id));
  const [statements, setStatements] = useState(false);
  const account = rows.find((a) => a.id === accountId);
  return (
    <View className="gap-3">
      {!account && <Text>Select an available account.</Text>}
      {rows.map((a) => (
        <Pressable
          key={a.id}
          accessibilityRole="button"
          accessibilityState={{ selected: a.id === accountId }}
          onPress={() => setAccountId(a.id)}
          className="rounded-xl border border-border px-3 py-2"
        >
          <Text weight={a.id === accountId ? "medium" : "regular"}>{a.id === accountId ? "✓ " : ""}{a.name}</Text>
          <Text variant="caption">{a.entityName} · {a.unclearedCount === null ? "Archived · statements" : `${a.unclearedCount} awaiting review`}</Text>
        </Pressable>
      ))}
      {account?.unclearedCount === null ? (
        <StatementPanel key={accountId} accountId={accountId} />
      ) : account && (
        <>
          <View className="flex-row gap-2">
            <Button label="Review" size="inline" variant={statements ? "secondary" : "primary"} onPress={() => setStatements(false)} />
            <Button label="Statements" size="inline" variant={statements ? "primary" : "secondary"} onPress={() => setStatements(true)} />
          </View>
          {statements
            ? <StatementPanel key={accountId} accountId={accountId} />
            : <ReviewQueue key={accountId} accountId={accountId} />}
        </>
      )}
    </View>
  );
}
