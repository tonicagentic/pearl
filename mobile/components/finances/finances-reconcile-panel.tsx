import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceRegister, useFinanceState } from "@/src/offline/finance-query";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { reviewBlocker } from "@/lib/finance/transaction-status";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import {
  fetchFinanceAccounts,
  fetchUncleared,
  reconcileFinanceAccount,
  runFinanceClassify,
  type FinancesTransaction,
  type UnclearedItem,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import { queryKeys } from "@/src/query-client";
import { StatementPanel } from "./statement-panel";
import { FinanceAutomationReview } from "./finance-automation-review";
import { TransactionDetailSheet, transactionAmount, transactionTitle } from "./transaction-detail-sheet";

type ReviewTransaction = FinancesTransaction & Pick<UnclearedItem, "ruleMatch">;

function blocker(row: ReviewTransaction) {
  return reviewBlocker({
    pending: false, // The review endpoint excludes pending transactions.
    plaidReviewReason: row.plaidReviewReason,
    categoryId: row.category?.id ?? null,
    categorySlug: row.category?.slug ?? null,
    groupKind: row.category?.groupKind,
    uncategorizedId: null,
  });
}

function groupByRule(items: ReviewTransaction[]) {
  const groups = new Map<string, { title: string; order: number; rows: ReviewTransaction[] }>();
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

function ReviewQueue({ account }: { account: ReviewAccount }) {
  const accountId = account.id;
  const { offline } = useNetworkStatus();
  const { pending } = useFinanceState();
  const client = useQueryClient();
  const [selected, setSelected] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [skipDetails, setSkipDetails] = useState("");
  const [showSkipped, setShowSkipped] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<ReviewTransaction | null>(null);
  const queue = useInfiniteQuery({
    enabled: !offline,
    queryKey: [...queryKeys.financesUncleared(accountId), "pages"],
    queryFn: ({ pageParam }) => fetchUncleared(accountId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const local = useFinanceRegister(`accountId=${encodeURIComponent(accountId)}`, queue);
  useFocusEffect(useCallback(() => {
    if (!offline) void client.refetchQueries({ queryKey: queryKeys.financesUncleared(accountId), stale: true });
  }, [accountId, client, offline]));
  const items = useMemo(() => {
    if (local) return local.items.filter(r => !r.pending && !r.reconciledAt);
    const byId = new Map<string, ReviewTransaction>();
    for (const page of queue.data?.pages ?? []) {
      const rows: readonly (UnclearedItem & Partial<FinancesTransaction>)[] = page.items;
      for (const row of rows) {
        byId.set(row.id, {
          ...row,
          amount: Number(row.amount ?? 0),
          type: row.type ?? "expense",
          account: row.account ?? { id: account.id, name: account.name, type: account.type ?? "unknown" },
        });
      }
    }
    return [...byId.values()];
  }, [account, queue.data, local]);
  const groups = useMemo(() => groupByRule(items), [items]);
  const eligible = items.filter((row) => !blocker(row));
  const selectedIds = eligible.filter((i) => selected.has(i.id)).map((i) => i.id);
  const total = local ? items.length : queue.data?.pages[0]?.total ?? 0;
  const blocked = offline || pending || busy || queue.isFetching || Boolean(local);
  const queryError = queue.error;

  async function write(operation: () => Promise<string>) {
    if (blocked) return;
    setBusy(true);
    setMessage("");
    setSkipDetails("");
    setShowSkipped(false);
    setError("");
    try {
      setMessage(await operation());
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
          return row ? `${row.date.slice(0, 10)} · ${transactionTitle(row)} · ${transactionAmount(row)}\n${reason}` : reason;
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
      <Text tone="muted">Open a posted transaction to edit or review it, or select ready transactions to review together. Review never verifies a statement.</Text>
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
            const title = transactionTitle(row);
            return (
              <View key={row.id} className="flex-row items-start rounded-2xl border border-border">
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={`Select ${title} for batch review`}
                  accessibilityState={{ checked, disabled: !canReview || blocked }}
                  disabled={!canReview || blocked}
                  className="size-12 items-center justify-center"
                  onPress={() => setSelected((previous) => {
                    const next = new Set(previous);
                    if (checked) next.delete(row.id);
                    else next.add(row.id);
                    return next;
                  })}
                >
                  <View className={`size-5 items-center justify-center rounded border ${checked ? "border-primary bg-primary" : "border-border"}`}>
                    {checked && <Text variant="caption" className="text-primary-foreground">✓</Text>}
                  </View>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title}`}
                  disabled={busy} onPress={() => setDetail(row)}
                  className="min-h-12 flex-1 gap-1 py-2.5 pr-3 active:opacity-70">
                  <Text weight="medium">{title}</Text>
                  <Text variant="secondary" tone="muted">
                    {row.date.slice(0, 10)} · {transactionAmount(row)}
                    {row.contact?.name ? ` · ${row.contact.name}` : ""}
                    {row.category?.name ? ` · ${row.category.name}` : ""}
                  </Text>
                  {reason && <Text variant="secondary">{reason}</Text>}
                </Pressable>
              </View>
            );
          })}
        </View>
      ))}
      {!local && queue.hasNextPage && (
        <Button label={`Load more (${items.length} of ${total})`} variant="secondary" loading={queue.isFetchingNextPage} disabled={blocked} onPress={() => void queue.fetchNextPage()} />
      )}
      {detail && <TransactionDetailSheet key={detail.id} transaction={detail}
        onClose={() => setDetail(null)} onRefresh={() => void queue.refetch()}
        staleReason={queryError ? "Refresh the review queue before confirming changes."
          : local ? "Refreshing transactions…" : undefined}
        onConfirmed={row => {
          if (row.status === "cleared" || blocker(row)) {
            setSelected(previous => {
              const next = new Set(previous);
              next.delete(row.id);
              return next;
            });
          }
        }} />}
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

type ReviewAccount = { id: string; name: string; type?: string; entityName: string; unclearedCount: number | null };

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
          <View className="flex-row flex-wrap gap-2">
            <Button label="Review transactions" size="inline" variant={statements ? "secondary" : "primary"} onPress={() => setStatements(false)} />
            <Button label="Statements" size="inline" variant={statements ? "primary" : "secondary"} onPress={() => setStatements(true)} />
          </View>
          {statements
            ? <StatementPanel key={accountId} accountId={accountId} />
            : <ReviewQueue key={accountId} account={account} />}
        </>
      )}
    </View>
  );
}
