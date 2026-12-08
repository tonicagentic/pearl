"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  fetchAccounts,
  fetchMerchants,
  fetchTransactions,
  patchTransaction,
  type FilterOptions,
  type FinanceAccount,
  type FinanceMerchant,
  type RegisterTransaction,
  type TransactionFilters,
} from "@/components/finances/api";

function statusLabel(status: RegisterTransaction["status"]) {
  switch (status) {
    case "pending":
      return "Pending";
    case "inbox":
      return "Inbox";
    case "categorized":
      return "Categorized";
    case "cleared":
      return "Cleared";
  }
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

function groupByDay(items: RegisterTransaction[]) {
  const sections: {
    dayKey: string;
    label: string;
    rows: RegisterTransaction[];
  }[] = [];
  const indexByKey = new Map<string, number>();
  for (const row of items) {
    const dayKey = dayKeyFromIso(row.date);
    const existing = indexByKey.get(dayKey);
    if (existing === undefined) {
      indexByKey.set(dayKey, sections.length);
      sections.push({
        dayKey,
        label: dayHeaderLabel(dayKey),
        rows: [row],
      });
    } else {
      sections[existing]!.rows.push(row);
    }
  }
  return sections;
}

function amountClass(amount: number) {
  if (amount > 0) return "text-emerald-600 dark:text-emerald-400";
  if (amount < 0) return "text-foreground";
  return "text-muted-foreground";
}

export function TransactionsRegister({
  filters = {},
  onFiltersChange,
}: {
  readonly filters?: TransactionFilters;
  readonly onFiltersChange?: (next: TransactionFilters) => void;
} = {}) {
  const [items, setItems] = useState<RegisterTransaction[]>([]);
  const [filterOptions, setFilterOptions] = useState<FilterOptions | null>(
    null,
  );
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<RegisterTransaction | null>(null);
  const [detailCategoryId, setDetailCategoryId] = useState("");
  const [detailMerchantId, setDetailMerchantId] = useState("");
  const [detailBillId, setDetailBillId] = useState("");
  const [detailWhy, setDetailWhy] = useState("");
  const [detailCounterpartyId, setDetailCounterpartyId] = useState("");
  const [merchants, setMerchants] = useState<FinanceMerchant[]>([]);
  const [localFilters, setLocalFilters] = useState<TransactionFilters>({});
  const [searchDraft, setSearchDraft] = useState(filters.q ?? "");

  const merged = useMemo(
    () => ({ ...filters, ...localFilters }),
    [filters, localFilters],
  );

  const q = merged.q ?? "";
  const accountId = merged.accountId ?? "";
  const categoryId = merged.categoryId ?? "";
  const inboxOnly = Boolean(merged.inboxOnly);
  const groupId = merged.groupId ?? "";
  const groupName = merged.groupName ?? "";
  const year = merged.year ?? "";
  const month = merged.month ?? "";
  const from = merged.from ?? "";
  const to = merged.to ?? "";

  const isDrilldown = Boolean(
    filters.categoryId ||
      filters.groupId ||
      filters.groupName ||
      filters.inboxOnly ||
      filters.from ||
      filters.to,
  );
  const showAccountPicker = !accountId && !isDrilldown;

  useEffect(() => {
    setLocalFilters({});
  }, [
    filters.accountId,
    filters.categoryId,
    filters.groupId,
    filters.groupName,
    filters.inboxOnly,
    filters.from,
    filters.to,
    filters.q,
  ]);

  const pushFilters = useCallback(
    (next: TransactionFilters) => {
      if (onFiltersChange) {
        onFiltersChange(next);
        return;
      }
      setLocalFilters({
        q: next.q,
        from: next.from,
        to: next.to,
        accountId: next.accountId,
      });
    },
    [onFiltersChange],
  );

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) ?? null,
    [accounts, accountId],
  );

  const queryKey = useMemo(
    () =>
      [
        q,
        accountId,
        categoryId,
        inboxOnly ? "1" : "",
        groupId,
        groupName,
        year,
        month,
        from,
        to,
      ].join("|"),
    [
      q,
      accountId,
      categoryId,
      inboxOnly,
      groupId,
      groupName,
      year,
      month,
      from,
      to,
    ],
  );

  const buildParams = useCallback(
    (cursor?: string | null) => {
      const p = new URLSearchParams();
      if (q.trim()) p.set("q", q.trim());
      if (accountId) p.set("accountId", accountId);
      if (categoryId) p.set("categoryId", categoryId);
      if (inboxOnly) p.set("inboxOnly", "1");
      if (groupId) p.set("groupId", groupId);
      if (groupName) p.set("groupName", groupName);
      if (year) p.set("year", year);
      if (month) p.set("month", month);
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      p.set("limit", "50");
      if (cursor) p.set("cursor", cursor);
      return p;
    },
    [
      q,
      accountId,
      categoryId,
      inboxOnly,
      groupId,
      groupName,
      year,
      month,
      from,
      to,
    ],
  );

  const setParam = (
    key: keyof TransactionFilters | "inboxOnly",
    value: string,
  ) => {
    const next: TransactionFilters = { ...merged };
    if (key === "inboxOnly") {
      if (value === "1") next.inboxOnly = true;
      else delete next.inboxOnly;
    } else if (value) {
      next[key] = value;
    } else {
      delete next[key];
    }
    if (key === "inboxOnly" || key === "categoryId") {
      delete next.groupId;
      delete next.groupName;
    }
    pushFilters(next);
  };

  const selectAccount = (id: string) => {
    pushFilters({ ...merged, accountId: id });
  };

  const clearAccount = () => {
    const next = { ...merged };
    delete next.accountId;
    pushFilters(next);
  };

  useEffect(() => {
    setSearchDraft(q);
  }, [q]);

  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === q.trim()) return;
    const t = window.setTimeout(() => setParam("q", trimmed), 250);
    return () => window.clearTimeout(t);
    // intentionally omit setParam / filters identity
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchDraft, q]);

  useEffect(() => {
    if (!showAccountPicker && !accountId) return;
    let cancelled = false;
    (async () => {
      setAccountsLoading(true);
      try {
        const payload = await fetchAccounts();
        if (!cancelled) setAccounts(payload.accounts);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not load accounts.",
          );
        }
      } finally {
        if (!cancelled) setAccountsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showAccountPicker, accountId]);

  useEffect(() => {
    if (showAccountPicker) {
      setItems([]);
      setNextCursor(null);
      setHasMore(false);
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const payload = await fetchTransactions(buildParams());
        if (cancelled) return;
        setItems(payload.items);
        setFilterOptions(payload.filterOptions);
        setNextCursor(payload.nextCursor);
        setHasMore(Boolean(payload.hasMore));
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load transactions.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [buildParams, queryKey, showAccountPicker]);

  useEffect(() => {
    if (!detail) return;
    setDetailCategoryId(detail.category?.id ?? "");
    setDetailMerchantId(detail.merchant?.id ?? "");
    setDetailBillId(detail.billId ?? detail.bill?.id ?? "");
    setDetailWhy(detail.why ?? "");
    setDetailCounterpartyId(detail.counterpartyAccount?.id ?? "");
  }, [detail]);

  useEffect(() => {
    if (!detail) return;
    let cancelled = false;
    void fetchMerchants()
      .then((payload) => {
        if (!cancelled) setMerchants(payload.merchants);
      })
      .catch(() => {
        /* picker still usable with empty list */
      });
    return () => {
      cancelled = true;
    };
  }, [detail]);

  const categoriesByGroup = useMemo(() => {
    const cats = filterOptions?.categories ?? [];
    const map = new Map<string, typeof cats>();
    for (const c of cats) {
      const key = c.groupName || "Other";
      const list = map.get(key) ?? [];
      list.push(c);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [filterOptions?.categories]);

  const sections = useMemo(() => groupByDay(items), [items]);

  const loadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    setError(null);
    try {
      const payload = await fetchTransactions(buildParams(nextCursor));
      setItems((prev) => [...prev, ...payload.items]);
      setNextCursor(payload.nextCursor);
      setHasMore(Boolean(payload.hasMore));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load more.");
    } finally {
      setLoadingMore(false);
    }
  };

  const applyLocalPatch = (
    id: string,
    patch: Partial<RegisterTransaction>,
  ) => {
    setItems((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
    setDetail((prev) => (prev?.id === id ? { ...prev, ...patch } : prev));
  };

  const onSaveDetail = async () => {
    if (!detail) return;
    setBusyId(detail.id);
    setError(null);
    try {
      const result = await patchTransaction(detail.id, {
        categoryId: detailCategoryId || null,
        merchantId: detailMerchantId || null,
        billId: detailBillId || null,
        why: detailWhy.trim() || null,
        counterpartyAccountId: detailCounterpartyId || null,
      });
      applyLocalPatch(detail.id, {
        type: result.item.type,
        category: result.item.category
          ? {
              id: result.item.category.id,
              name: result.item.category.name,
              code: result.item.category.code ?? null,
              slug: result.item.category.slug,
              groupName: result.item.category.groupName ?? null,
            }
          : null,
        merchant: result.item.merchant ?? null,
        billId: result.item.billId ?? null,
        bill: result.item.bill ?? null,
        transferPairId: result.item.transferPairId ?? null,
        counterpartyAccount: result.item.counterpartyAccount ?? null,
        why: result.item.why ?? null,
        status:
          detail.status === "cleared"
            ? "cleared"
            : result.item.category
              ? "categorized"
              : "inbox",
      });
      if (result.item.category?.id) {
        setDetailCategoryId(result.item.category.id);
      }
      setDetailMerchantId(result.item.merchant?.id ?? "");
      setDetailBillId(result.item.billId ?? result.item.bill?.id ?? "");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update classification.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const detailDirty =
    detail !== null &&
    (detailCategoryId !== (detail.category?.id ?? "") ||
      detailMerchantId !== (detail.merchant?.id ?? "") ||
      detailBillId !== (detail.billId ?? detail.bill?.id ?? "") ||
      detailWhy.trim() !== (detail.why ?? "").trim() ||
      detailCounterpartyId !== (detail.counterpartyAccount?.id ?? ""));

  const onReconcileToggle = async (row: RegisterTransaction) => {
    setBusyId(row.id);
    setError(null);
    try {
      const clear = row.status !== "cleared";
      await patchTransaction(row.id, { reconcile: clear });
      applyLocalPatch(row.id, {
        reconciledAt: clear ? new Date().toISOString() : null,
        status: clear ? "cleared" : row.category ? "categorized" : "inbox",
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update reconcile.",
      );
    } finally {
      setBusyId(null);
    }
  };

  if (showAccountPicker) {
    return (
      <div className="flex flex-col gap-6">
        <header>
          <h1 className="text-lg font-semibold">Accounts</h1>
          <p className="text-sm text-muted-foreground">
            Choose an account to view its register.
          </p>
        </header>

        {error ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {accountsLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
            Loading accounts…
          </div>
        ) : accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No linked accounts yet. Connect a bank under Settings → Money.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {accounts.map((account) => (
              <li key={account.id}>
                <button
                  type="button"
                  onClick={() => selectAccount(account.id)}
                  className="flex w-full flex-col gap-1 rounded-lg border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">
                        {account.name}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {account.institutionName ?? account.sourceLabel}
                        {account.entityName ? ` · ${account.entityName}` : ""}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-semibold tabular-nums">
                        {account.balanceLabel}
                      </div>
                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        Bal
                      </div>
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          {!isDrilldown ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2"
              onClick={clearAccount}
            >
              <ChevronLeftIcon className="size-4" aria-hidden />
              Accounts
            </Button>
          ) : null}
        </div>
        <div>
          <h1 className="text-lg font-semibold">
            {selectedAccount?.name ?? "Accounts"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {selectedAccount
              ? `${selectedAccount.balanceLabel} · ${selectedAccount.institutionName ?? selectedAccount.sourceLabel}`
              : "Search and filter this register."}
          </p>
        </div>
      </header>

      <div className="sticky top-0 z-10 -mx-1 flex flex-col gap-2 bg-background px-1 py-2">
        <div className="flex flex-wrap gap-2">
          <input
            className="h-9 min-w-[12rem] flex-1 rounded-md border bg-background px-3 text-sm"
            placeholder="Search transactions"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
          />
          <button
            type="button"
            aria-pressed={inboxOnly}
            onClick={() => setParam("inboxOnly", inboxOnly ? "" : "1")}
            className={
              inboxOnly
                ? "inline-flex h-9 items-center rounded-md border border-border/50 bg-muted px-3 text-sm font-medium"
                : "inline-flex h-9 items-center rounded-md border px-3 text-sm text-muted-foreground hover:text-foreground"
            }
          >
            Inbox
          </button>
          <label className="flex h-9 items-center gap-1.5 rounded-md border px-2 text-xs text-muted-foreground">
            From
            <input
              type="date"
              className="h-7 rounded border-0 bg-transparent text-sm text-foreground"
              value={from}
              onChange={(e) => setParam("from", e.target.value)}
            />
          </label>
          <label className="flex h-9 items-center gap-1.5 rounded-md border px-2 text-xs text-muted-foreground">
            To
            <input
              type="date"
              className="h-7 rounded border-0 bg-transparent text-sm text-foreground"
              value={to}
              onChange={(e) => setParam("to", e.target.value)}
            />
          </label>
        </div>
        {isDrilldown ? (
          <div className="flex flex-wrap gap-2">
            <select
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={accountId}
              onChange={(e) => setParam("accountId", e.target.value)}
            >
              <option value="">All accounts</option>
              {(accounts.length
                ? accounts
                : filterOptions?.accounts ?? []
              ).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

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
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No transactions match.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {sections.map((section) => (
            <section key={section.dayKey}>
              <h2 className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {section.label}
              </h2>
              <ul className="divide-y rounded-lg border bg-card">
                {section.rows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-muted/30"
                      onClick={() => setDetail(row)}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">
                          {row.memo || "Untitled"}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {row.transferPairId
                            ? row.counterpartyAccount?.name
                              ? `Paired transfer → ${row.counterpartyAccount.name}`
                              : "Paired transfer"
                            : row.counterpartyAccount?.name
                              ? `Transfer → ${row.counterpartyAccount.name}`
                              : row.merchant?.name
                                ? `Merchant ${row.merchant.name}`
                                : statusLabel(row.status)}
                          {!row.counterpartyAccount?.name &&
                          !row.transferPairId &&
                          row.category?.name
                            ? ` · What ${
                                row.category.code
                                  ? `${row.category.code} ${row.category.name}`
                                  : row.category.name
                              }`
                            : ""}
                          {!accountId && row.account?.name
                            ? ` · ${row.account.name}`
                            : ""}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div
                          className={`text-sm font-medium tabular-nums ${amountClass(row.amount)}`}
                        >
                          {row.amountLabel}
                        </div>
                        {accountId && row.balanceAfterLabel ? (
                          <div className="text-[11px] tabular-nums text-muted-foreground">
                            Bal {row.balanceAfterLabel}
                          </div>
                        ) : null}
                      </div>
                      <ChevronRightIcon
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {hasMore ? (
        <Button
          variant="outline"
          disabled={loadingMore}
          onClick={() => void loadMore()}
        >
          {loadingMore ? "Loading…" : "Load more"}
        </Button>
      ) : null}

      <Sheet
        open={detail !== null}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <SheetContent side="right" className="sm:max-w-md">
          {detail ? (
            <>
              <SheetHeader>
                <SheetTitle>{detail.memo || "Untitled"}</SheetTitle>
                <SheetDescription>
                  {new Date(detail.date).toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                  {detail.account?.name ? ` · ${detail.account.name}` : ""}
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-1 flex-col gap-4 px-4">
                <div>
                  <div className="text-xs text-muted-foreground">Amount</div>
                  <div
                    className={`text-2xl font-semibold tabular-nums ${amountClass(detail.amount)}`}
                  >
                    {detail.amountLabel}
                  </div>
                  {accountId && detail.balanceAfterLabel ? (
                    <div className="mt-1 text-sm text-muted-foreground">
                      Bal {detail.balanceAfterLabel}
                    </div>
                  ) : null}
                </div>
                <div>
                  <div className="mb-1 text-xs text-muted-foreground">
                    Status
                  </div>
                  <div className="text-sm">{statusLabel(detail.status)}</div>
                </div>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-muted-foreground">Merchant</span>
                  <select
                    className="h-9 rounded-md border bg-background px-3 text-sm"
                    value={detailMerchantId}
                    disabled={busyId === detail.id}
                    onChange={(e) => setDetailMerchantId(e.target.value)}
                  >
                    <option value="">No merchant</option>
                    {merchants.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-muted-foreground">What</span>
                  <select
                    className="h-9 rounded-md border bg-background px-3 text-sm"
                    value={detailCategoryId}
                    disabled={busyId === detail.id}
                    onChange={(e) => setDetailCategoryId(e.target.value)}
                  >
                    <option value="">Uncategorized</option>
                    {categoriesByGroup.map(([groupName, cats]) => (
                      <optgroup key={groupName} label={groupName}>
                        {cats.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code ? `${c.code} · ${c.name}` : c.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-muted-foreground">Bill</span>
                  <select
                    className="h-9 rounded-md border bg-background px-3 text-sm"
                    value={detailBillId}
                    disabled={busyId === detail.id}
                    onChange={(e) => setDetailBillId(e.target.value)}
                  >
                    <option value="">No bill</option>
                    {(filterOptions?.bills ?? []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-muted-foreground">
                    Transfer to…
                  </span>
                  <select
                    className="h-9 rounded-md border bg-background px-3 text-sm"
                    value={detailCounterpartyId}
                    disabled={busyId === detail.id}
                    onChange={(e) => setDetailCounterpartyId(e.target.value)}
                  >
                    <option value="">Not a transfer</option>
                    {(filterOptions?.accounts ?? [])
                      .filter((a) => a.id !== detail.account?.id)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                  {detail.transferPairId ? (
                    <span className="text-xs text-muted-foreground">
                      Paired transfer — clearing “Transfer to…” unlinks both
                      legs.
                    </span>
                  ) : null}
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs text-muted-foreground">
                    Why (optional)
                  </span>
                  <textarea
                    className="min-h-[4.5rem] rounded-md border bg-background px-3 py-2 text-sm"
                    value={detailWhy}
                    disabled={busyId === detail.id}
                    onChange={(e) => setDetailWhy(e.target.value)}
                    placeholder="Short note about this charge"
                  />
                </label>
              </div>
              <SheetFooter>
                <Button
                  variant={
                    detail.status === "cleared" ? "secondary" : "outline"
                  }
                  disabled={busyId === detail.id}
                  onClick={() => void onReconcileToggle(detail)}
                >
                  {detail.status === "cleared" ? "Uncleared" : "Clear"}
                </Button>
                <Button
                  disabled={busyId === detail.id || !detailDirty}
                  onClick={() => void onSaveDetail()}
                >
                  {busyId === detail.id ? "Saving…" : "Save"}
                </Button>
              </SheetFooter>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
