import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceRegister, useFinanceState } from "@/src/offline/finance-query";

import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { CheckIcon } from "@/components/ui/icons";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { reviewBlocker } from "@/lib/finance/transaction-status";
import { cn } from "@/lib/utils";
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
import { FinanceTargetPicker } from "./finance-target-picker";
import {
  FinanceButton as Button, Disclosure, FinanceCard, FinanceDivider, FinanceEmpty, FinanceSection, SegmentedControl, financeDate, tabular,
} from "./finance-ui";
import { TransactionDetailSheet } from "./transaction-detail-sheet";
import { transactionAmount, transactionCategory, transactionTitle } from "./transaction-row";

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
      title: row.ruleMatch ? `Rule: ${row.ruleMatch.name}` : "Other transactions",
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
          return row ? `${financeDate(row.date)} · ${transactionTitle(row)} · ${transactionAmount(row)}\n${reason}` : reason;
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
      return `Across all accounts: ${result.categorize.appliedCount} of ${result.categorize.inboxCount} categorized, ${result.billMatch?.matchedCount ?? 0} bills matched, ${result.transfers?.pairedCount ?? 0} transfers paired, ${result.reconcile.clearedCount} reviewed.`;
    });
  }

  return (
    <View className="gap-5">
      <FinanceCard>
        <View className="gap-1">
          <Text variant="title" style={tabular}>{total} to review</Text>
          <Text variant="secondary">
            {eligible.length || !items.length ? `${eligible.length} ready` : "Choose categories to get these ready"}{items.length < total ? ` · showing ${items.length}` : ""}
          </Text>
        </View>
        {items.length > 0 && <>
          <View className="flex-row flex-wrap gap-2">
            {eligible.length ? <Button label={selectedIds.length ? "Clear selection" : "Select ready transactions"}
              variant="secondary" size="sm" disabled={selectedIds.length ? busy : blocked}
              onPress={() => setSelected(selectedIds.length ? new Set() : new Set(eligible.map((i) => i.id)))} /> : null}
            <Button label="Auto-categorize" variant={eligible.length ? "ghost" : "secondary"} size="sm" disabled={blocked} onPress={classify} />
          </View>
          {selectedIds.length > 0 && (
            <Button label={`Mark reviewed (${selectedIds.length})`} loading={busy} disabled={blocked} onPress={review} />
          )}
        </>}
        {message ? <Text variant="secondary" tone="default">{message}</Text> : null}
        {skipDetails ? (
          <Disclosure label="Show skipped transactions"><Text variant="secondary">{skipDetails}</Text></Disclosure>
        ) : null}
        {error ? <Text variant="secondary" tone="destructive">{error}</Text> : null}
        {(offline || pending) && <Text variant="caption">You can edit transactions now. Sync before marking them reviewed.</Text>}
      </FinanceCard>
      {queryError && <RetryBanner message={queryError.message} onPress={() => void invalidateFinanceQueries(client)} />}
      {(busy || (queue.isFetching && !queue.data)) && <ActivityIndicator />}
      {queue.data && items.length === 0 && !queue.error && !offline && (
        <FinanceCard flush><FinanceEmpty title="All caught up" detail="No transactions need review in this account." /></FinanceCard>
      )}
      {groups.map((section) => (
        <FinanceSection key={section.key} title={groups.length === 1 && section.key === "__unmatched__" ? "Transactions" : section.title}
          detail={groups.length > 1 ? `${section.rows.length} ${section.rows.length === 1 ? "transaction" : "transactions"}` : undefined}>
          <FinanceCard flush>
            {section.rows.map((row, i) => {
              const reason = blocker(row);
              const canReview = !reason;
              const checked = canReview && selected.has(row.id);
              const title = transactionTitle(row);
              const subtitle = [financeDate(row.date), transactionCategory(row), row.contact?.name].filter(Boolean).join(" · ");
              return (
                <View key={row.id}>
                  {i > 0 ? <FinanceDivider inset={eligible.length ? 48 : 16} /> : null}
                  <View className="flex-row items-center">
                    {eligible.length ? <Pressable
                      accessibilityRole="checkbox"
                      accessibilityLabel={`Select ${title} for batch review`}
                      accessibilityState={{ checked, disabled: !canReview || blocked }}
                      disabled={!canReview || blocked}
                      className="h-14 w-12 items-center justify-center"
                      onPress={() => setSelected((previous) => {
                        const next = new Set(previous);
                        if (checked) next.delete(row.id);
                        else next.add(row.id);
                        return next;
                      })}
                    >
                      <View className={cn("size-5 items-center justify-center rounded-md border",
                        checked ? "border-foreground bg-foreground" : "border-border", !canReview && "opacity-40")}>
                        {checked && <Icon as={CheckIcon} size={13} className="text-background" />}
                      </View>
                    </Pressable> : null}
                    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title}`}
                      disabled={busy} onPress={() => setDetail(row)}
                      className={cn("min-h-14 flex-1 flex-row items-center gap-3 py-3 pr-4 active:opacity-70", !eligible.length && "pl-4")}>
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text variant="detail" weight="medium" numberOfLines={1}>{title}</Text>
                        <Text variant="secondary" numberOfLines={1}>{subtitle}</Text>
                        {row.plaidReviewReason && reason ? <Text variant="caption" tone="destructive">{reason}</Text> : null}
                      </View>
                      <Text variant="detail" weight="medium" style={tabular}>{transactionAmount(row)}</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </FinanceCard>
        </FinanceSection>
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

export type ReconcileTab = "review" | "statements";

export function FinancesReconcilePanel({ initialAccountId = "", initialTab = "review" }: {
  readonly initialAccountId?: string; readonly initialTab?: ReconcileTab;
} = {}) {
  const { offline } = useNetworkStatus();
  const accounts = useQuery({ queryKey: queryKeys.financesAccounts, queryFn: fetchFinanceAccounts });
  const rows = accounts.data && [
    ...accounts.data.accounts,
    ...(accounts.data.archivedAccounts ?? []).map(a => ({ ...a, unclearedCount: null })),
  ];
  return (
    <View className="gap-4 pb-2">
      {accounts.error && (
        <RetryBanner message={accounts.error.message} onPress={() => { if (!offline) void accounts.refetch(); }} />
      )}
      {accounts.isFetching && !rows && <ActivityIndicator />}
      {!offline && !accounts.error && rows?.length === 0 && (
        <FinanceCard flush><FinanceEmpty title="No accounts yet" detail="Connect a bank to review transactions." /></FinanceCard>
      )}
      {offline && !rows && <ErrorState variant="offline" compact />}
      {rows && rows.length > 0 && <AccountReview key={`${initialAccountId}:${initialTab}`} rows={rows}
        initialAccountId={initialAccountId} initialTab={initialTab} />}
    </View>
  );
}

type ReviewAccount = { id: string; name: string; type?: string; entityName: string; unclearedCount: number | null };

function AccountReview({ rows, initialAccountId, initialTab }: {
  rows: ReviewAccount[]; initialAccountId: string; initialTab: ReconcileTab;
}) {
  const [accountId, setAccountId] = useState(() =>
    initialAccountId || (rows.find((a) => (a.unclearedCount ?? 0) > 0)?.id ?? rows[0].id));
  const [tab, setTab] = useState<ReconcileTab>(initialTab);
  const account = rows.find((a) => a.id === accountId);
  const archived = account?.unclearedCount === null;
  return (
    <View className="gap-4">
      <SegmentedControl value={tab} onChange={setTab}
        options={[{ value: "review", label: "Review" }, { value: "statements", label: "Statements" }]} />
      <FinanceTargetPicker label="Account" allowEmpty={false} emptyLabel="Choose an account" value={accountId}
        onChange={setAccountId}
        options={rows.map(a => ({ id: a.id, name: a.name,
          groupName: a.unclearedCount === null ? "Archived" : `${a.unclearedCount} to review · ${a.entityName}` }))} />
      {account && (tab === "statements"
        ? <StatementPanel key={accountId} accountId={accountId} />
        : archived
          ? <FinanceCard flush><FinanceEmpty title="Archived account" detail="Only statements are available for archived accounts.">
              <Button label="Open statements" size="sm" variant="secondary" onPress={() => setTab("statements")} />
            </FinanceEmpty></FinanceCard>
          : <ReviewQueue key={accountId} account={account} />)}
      {tab === "review" && <FinanceAutomationReview />}
    </View>
  );
}
