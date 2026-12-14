"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  fetchAccounts,
  fetchBills,
  fetchCategories,
  fetchUncleared,
  patchTransaction,
  reconcileAccount,
  reviewBlockReason,
  runFinanceClassify,
  type CategoryGroup,
  type FinanceAccount,
  type FinanceBill,
  type UnclearedItem } from "@/components/finances/api";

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
    if (existing) {
      existing.rows.push(row);
    } else {
      map.set(key, { key, title, sortOrder, rows: [row] });
    }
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

export function ReconcilePanel({
  accountId = "",
  onAccountIdChange,
  onClassified }: {
  readonly accountId?: string;
  readonly onAccountIdChange?: (id: string) => void;
  readonly onClassified?: () => void;
} = {}) {
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [groups, setGroups] = useState<CategoryGroup[]>([]);
  const [bills, setBills] = useState<FinanceBill[]>([]);
  const [items, setItems] = useState<UnclearedItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [runningClassify, setRunningClassify] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const account = useMemo(
    () => accounts.find((a) => a.id === accountId) ?? null,
    [accounts, accountId],
  );

  const categories = useMemo(
    () =>
      groups.flatMap((g) =>
        g.categories.map((c) => ({ ...c, groupName: g.name })),
      ),
    [groups],
  );

  const sections = useMemo(() => groupByRule(items), [items]);
  const eligible = useMemo(() => items.filter((row) => !reviewBlockReason(row)), [items]);
  const disabled = loading || busy || runningClassify;

  const reload = useCallback(async (id: string) => {
    const [acc, cats, uncleared, billsPayload] = await Promise.all([
      fetchAccounts(),
      fetchCategories(),
      id ? fetchUncleared(id) : null,
      fetchBills() ]);
    setAccounts(acc.accounts);
    setGroups(cats.groups);
    if (id && !acc.accounts.some((a) => a.id === id)) {
      setItems([]);
      setNextCursor(null);
      setTotal(null);
      setSelected(new Set());
      setError("This account is no longer active. Choose another account to review.");
      return;
    }
    setItems(uncleared?.items ?? []);
    setNextCursor(uncleared?.nextCursor ?? null);
    setTotal(uncleared?.total ?? 0);
    setBills(billsPayload.bills);
    setSelected(new Set());
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        if (!accountId) {
          const acc = await fetchAccounts();
          if (cancelled) return;
          setAccounts(acc.accounts);
          const nextId = acc.accounts.find((a) => a.unclearedCount > 0)?.id ?? acc.accounts[0]?.id;
          if (nextId) onAccountIdChange?.(nextId);
          return;
        }
        await reload(accountId);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not load transactions for review.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, onAccountIdChange, reload]);

  const loadMore = async () => {
    if (!nextCursor || disabled) return;
    setBusy(true);
    setError(null);
    try {
      const page = await fetchUncleared(accountId, nextCursor);
      setItems((prev) => [...prev, ...page.items]);
      setNextCursor(page.nextCursor);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load more transactions.");
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const assign = async (id: string, changes: { categoryId?: string | null; billId?: string | null }) => {
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      const { item } = await patchTransaction(id, changes);
      setItems((rows) => rows.map((row) => row.id === id ? {
        ...row,
        pending: item.pending,
        category: item.category ? { ...item.category, slug: item.category.slug ?? "" } : null,
        bill: item.bill,
        billId: item.billId,
      } : row));
      if (selected.has(id)) toggle(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update transaction.");
    } finally {
      setBusy(false);
    }
  };

  const onReviewSelected = async () => {
    const ids = eligible.filter((row) => selected.has(row.id)).map((row) => row.id);
    if (!accountId || !ids.length || disabled) return;
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      const { updated, skipped } = await reconcileAccount(accountId, ids, true);
      setSelected(new Set());
      setSummary(`Reviewed ${updated} of ${ids.length}.` +
        (skipped ? ` Skipped ${skipped} changed or ineligible transactions.` : ""));
      await reload(accountId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update review.");
    } finally {
      setBusy(false);
    }
  };

  const onRunClassify = async () => {
    setRunningClassify(true);
    setError(null);
    setSummary(null);
    try {
      const result = await runFinanceClassify();
      const flagged = (result.dedupe?.flaggedCount ?? 0) + (result.transfers?.flaggedCount ?? 0);
      setSummary([
        `Categorized ${result.categorize.appliedCount} of ${result.categorize.inboxCount}`,
        `bills matched ${result.billMatch?.matchedCount ?? 0}`,
        `transfers paired ${result.transfers?.pairedCount ?? 0}`,
        `possible duplicates or transfers flagged ${flagged}`,
      ].join(" · "));
      await reload(accountId);
      onClassified?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not run classify.",
      );
    } finally {
      setRunningClassify(false);
    }
  };

  return (
 <div className="flex flex-col gap-6">
 <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
 <h1 className="text-lg font-semibold">Review transactions</h1>
 <p className="text-sm text-muted-foreground">
            Mark posted, categorized transactions as reviewed. This does not
            verify a bank statement. Classification applies rules across accounts.
          </p>
        </div>
        <Button
          onClick={() => void onRunClassify()}
          disabled={disabled}
        >
          {runningClassify ? (
            <>
 <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
              Running…
            </>
          ) : (
            "Run classify"
          )}
        </Button>
      </header>

      {summary ? (
 <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          {summary}
        </p>
      ) : null}

      {error ? (
 <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {loading ? (
 <div className="flex items-center gap-2 text-sm text-muted-foreground">
 <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
          Loading transactions…
        </div>
      ) : (
        <>
 <div className="rounded-lg border bg-card p-4">
 <label className="text-sm font-medium">Account</label>
            <select
 className="mt-2 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={account?.id ?? ""}
              disabled={disabled}
              onChange={(e) => onAccountIdChange?.(e.target.value)}
            >
              {!account ? <option value="">Select an active account</option> : null}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.unclearedCount ? ` (${a.unclearedCount} to review)` : ""}
                </option>
              ))}
            </select>
            {account && total != null ? (
              <p className="mt-3 text-sm text-muted-foreground">
                Showing {items.length} of {total} to review · {eligible.length} eligible on screen
              </p>
            ) : null}
          </div>

 <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelected(new Set(eligible.map((row) => row.id)))}
              disabled={disabled || eligible.length === 0}
            >
              Select eligible shown
            </Button>
            <Button
              size="sm"
              onClick={() => void onReviewSelected()}
              disabled={disabled || selected.size === 0}
            >
              Mark reviewed ({selected.size})
            </Button>
          </div>

          {items.length === 0 && !error ? (
 <p className="text-sm text-muted-foreground">
              {accountId
                ? "No posted transactions awaiting review for this account."
                : "No active account selected for review."}
            </p>
          ) : (
 <div className="flex flex-col gap-4">
              {sections.map((section) => (
                <section key={section.key}>
 <h2 className="mb-1 px-1 text-xs font-semibold text-muted-foreground">
                    {section.title}
 <span className="ml-2 font-normal normal-case tracking-normal">
                      ({section.rows.length})
                    </span>
                  </h2>
 <ul className="divide-y rounded-lg border bg-card">
                    {section.rows.map((row) => {
                      const reason = reviewBlockReason(row);
                      return (
                        <li
                          key={row.id}
 className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                        >
 <label className="flex min-w-0 flex-1 items-start gap-3">
                            <input
                              type="checkbox"
 className="mt-1"
                              checked={selected.has(row.id)}
                              disabled={disabled || Boolean(reason)}
                              onChange={() => toggle(row.id)}
                            />
 <span className="min-w-0">
 <span className="block text-sm font-medium">
                                {row.memo || "Untitled"}
                              </span>
 <span className="text-xs text-muted-foreground">
                                {new Date(row.date).toLocaleDateString("en-US", { timeZone: "UTC" })}
                                {row.contact?.name
                                  ? ` · Who ${row.contact.name}`
                                  : ""}
                                {row.merchant?.name
                                  ? ` · ${row.merchant.name}`
                                  : ""}
                                {reason ? ` · ${reason}` : ""}
                              </span>
                            </span>
                          </label>
 <div className="flex flex-wrap items-center gap-2 pl-7 sm:pl-0">
                            <select
 className="h-8 max-w-[12rem] rounded-md border bg-background px-2 text-xs"
                              value={row.category?.id ?? ""}
                              disabled={busy || runningClassify}
                              onChange={(e) =>
                                void assign(row.id, { categoryId: e.target.value || null })
                              }
                            >
                              <option value="">Uncategorized</option>
                              {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.groupName} · {c.name}
                                </option>
                              ))}
                            </select>
                            <select
 className="h-8 max-w-[10rem] rounded-md border bg-background px-2 text-xs"
                              value={row.billId ?? row.bill?.id ?? ""}
                              disabled={busy || runningClassify}
                              onChange={(e) =>
                                void assign(row.id, { billId: e.target.value || null })
                              }
                            >
                              <option value="">No bill</option>
                              {bills.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
 <span className="min-w-[5.5rem] text-right text-sm font-medium tabular-nums">
                              {row.amountLabel}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
          {nextCursor ? (
            <Button variant="outline" disabled={disabled} onClick={() => void loadMore()}>
              Load more transactions
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
