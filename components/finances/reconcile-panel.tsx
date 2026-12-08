"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  fetchAccounts,
  fetchBills,
  fetchCategories,
  fetchUncleared,
  patchTransaction,
  reconcileAccount,
  runFinanceClassify,
  type CategoryGroup,
  type FinanceAccount,
  type FinanceBill,
  type UnclearedItem,
} from "@/components/finances/api";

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
  onClassified,
}: {
  readonly accountId?: string;
  readonly onAccountIdChange?: (id: string) => void;
  readonly onClassified?: () => void;
} = {}) {
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [groups, setGroups] = useState<CategoryGroup[]>([]);
  const [bills, setBills] = useState<FinanceBill[]>([]);
  const [items, setItems] = useState<UnclearedItem[]>([]);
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

  const reload = useCallback(async (id: string) => {
    const [acc, cats, uncleared, billsPayload] = await Promise.all([
      fetchAccounts(),
      fetchCategories(),
      id ? fetchUncleared(id) : Promise.resolve({ items: [] as UnclearedItem[] }),
      fetchBills(),
    ]);
    setAccounts(acc.accounts);
    setGroups(cats.groups);
    setItems(uncleared.items);
    setBills(billsPayload.bills);
    setSelected(new Set());
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const acc = await fetchAccounts();
        if (cancelled) return;
        setAccounts(acc.accounts);
        const nextId =
          accountId ||
          acc.accounts.find((a) => a.needsReconcile)?.id ||
          acc.accounts[0]?.id ||
          "";
        if (nextId && nextId !== accountId) {
          onAccountIdChange?.(nextId);
          return;
        }
        await reload(nextId);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not load reconcile.",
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

  const setAccount = (id: string) => {
    onAccountIdChange?.(id);
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectClearable = () => {
    setSelected(
      new Set(
        items
          .filter((i) => i.category && i.category.slug !== "uncategorized")
          .map((i) => i.id),
      ),
    );
  };

  const onAssignCategory = async (id: string, categoryId: string) => {
    setBusy(true);
    setError(null);
    try {
      await patchTransaction(id, { categoryId: categoryId || null });
      await reload(accountId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not categorize.");
    } finally {
      setBusy(false);
    }
  };

  const onAssignBill = async (id: string, billId: string) => {
    setBusy(true);
    setError(null);
    try {
      await patchTransaction(id, { billId: billId || null });
      await reload(accountId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not link bill.");
    } finally {
      setBusy(false);
    }
  };

  const onClearSelected = async () => {
    if (!accountId || selected.size === 0) return;
    setBusy(true);
    setError(null);
    try {
      await reconcileAccount(accountId, [...selected], true);
      await reload(accountId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear.");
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
      setSummary(
        `Categorized ${result.categorize.appliedCount} of ${result.categorize.inboxCount} · bills ${result.billMatch?.matchedCount ?? 0} · transfers ${result.transfers?.pairedCount ?? 0} · cleared ${result.reconcile.clearedCount}`,
      );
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
          <h1 className="text-lg font-semibold">Reconcile</h1>
          <p className="text-sm text-muted-foreground">
            Clear inbox and match the books. Run classify to apply bank rules
            and merchants, then mark categorized lines cleared.
          </p>
        </div>
        <Button
          onClick={() => void onRunClassify()}
          disabled={runningClassify || busy}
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
          Loading reconcile…
        </div>
      ) : (
        <>
          <div className="rounded-lg border bg-card p-4">
            <label className="text-sm font-medium">Account</label>
            <select
              className="mt-2 h-9 w-full rounded-md border bg-background px-3 text-sm"
              value={accountId}
              onChange={(e) => setAccount(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.needsReconcile ? ` (${a.unclearedCount} uncleared)` : ""}
                </option>
              ))}
            </select>
            {account ? (
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div>
                  <div className="text-xs text-muted-foreground">Statement</div>
                  <div className="font-medium tabular-nums">
                    {account.balanceLabel}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Books</div>
                  <div className="font-medium tabular-nums">
                    {account.booksBalanceLabel}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Uncleared</div>
                  <div className="font-medium tabular-nums">
                    {account.unclearedCount}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Inbox</div>
                  <div className="font-medium tabular-nums">
                    {account.inboxCount}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={selectClearable}
              disabled={busy || items.length === 0}
            >
              Select categorized
            </Button>
            <Button
              size="sm"
              onClick={() => void onClearSelected()}
              disabled={busy || selected.size === 0}
            >
              Clear selected ({selected.size})
            </Button>
          </div>

          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {accountId
                ? "No uncleared transactions for this account."
                : "Pick an account to reconcile."}
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {sections.map((section) => (
                <section key={section.key}>
                  <h2 className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {section.title}
                    <span className="ml-2 font-normal normal-case tracking-normal">
                      ({section.rows.length})
                    </span>
                  </h2>
                  <ul className="divide-y rounded-lg border bg-card">
                    {section.rows.map((row) => {
                      const needsCategory =
                        !row.category || row.category.slug === "uncategorized";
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
                              disabled={needsCategory}
                              onChange={() => toggle(row.id)}
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium">
                                {row.memo || "Untitled"}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {new Date(row.date).toLocaleDateString("en-US")}
                                {row.contact?.name
                                  ? ` · Who ${row.contact.name}`
                                  : ""}
                                {row.merchant?.name
                                  ? ` · ${row.merchant.name}`
                                  : ""}
                                {needsCategory ? " · needs category" : ""}
                              </span>
                            </span>
                          </label>
                          <div className="flex flex-wrap items-center gap-2 pl-7 sm:pl-0">
                            <select
                              className="h-8 max-w-[12rem] rounded-md border bg-background px-2 text-xs"
                              value={row.category?.id ?? ""}
                              disabled={busy || runningClassify}
                              onChange={(e) =>
                                void onAssignCategory(row.id, e.target.value)
                              }
                            >
                              <option value="">Uncategorized</option>
                              {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                            <select
                              className="h-8 max-w-[10rem] rounded-md border bg-background px-2 text-xs"
                              value={row.billId ?? row.bill?.id ?? ""}
                              disabled={busy || runningClassify}
                              onChange={(e) =>
                                void onAssignBill(row.id, e.target.value)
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
        </>
      )}
    </div>
  );
}
