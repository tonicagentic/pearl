"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { isTransferCategory, patchRegisterRows, stillInRegister } from "@/lib/finance/transaction-edit";
import { formatPlaidFreshnessLabel } from "@/lib/finance/plaid-freshness";
import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle } from "@/components/ui/sheet";
import {
  fetchAccounts,
  fetchMerchants,
  fetchTransactions,
  patchTransaction,
  refreshRegister,
  RegisterConflict,
  reviewBlockReason,
  type ArchivedAccount,
  type FilterOptions,
  type FinanceAccount,
  type FinanceMerchant,
  type RegisterTransaction,
  type TransactionFilters } from "@/components/finances/api";

function statusLabel(status: RegisterTransaction["status"]) {
  switch (status) {
    case "pending":
      return "Pending";
    case "inbox":
      return "Inbox";
    case "categorized":
      return "Categorized";
    case "cleared":
      return "Reviewed";
  }
}

function dayKeyFromIso(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function dayHeaderLabel(dayKey: string) {
  const [y, m, d] = dayKey.split("-").map(Number);
  if (!y || !m || !d) return dayKey;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric" });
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
        rows: [row] });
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
  refreshKey = 0,
  onFiltersChange }: {
  readonly filters?: TransactionFilters;
  readonly refreshKey?: number;
  readonly onFiltersChange?: (next: TransactionFilters) => void;
} = {}) {
  const router = useRouter();
  const [items, setItems] = useState<RegisterTransaction[]>([]);
  const [filterOptions, setFilterOptions] = useState<FilterOptions | null>(
    null,
  );
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [archived, setArchived] = useState<ArchivedAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const requestVersion = useRef(0);
  const loaded = useRef({ key: "", count: 0 });
  const [revision, setRevision] = useState(0);
  const [offline, setOffline] = useState(false);
  const [stale, setStale] = useState(false);
  const [bankNotice, setBankNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const [learnMerchant, setLearnMerchant] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<RegisterTransaction | null>(null);
  const [detailCategoryId, setDetailCategoryId] = useState("");
  const [detailMerchantId, setDetailMerchantId] = useState("");
  const [detailBillId, setDetailBillId] = useState("");
  const [detailWhy, setDetailWhy] = useState("");
  const [detailCounterpartyId, setDetailCounterpartyId] = useState("");
  const [merchants, setMerchants] = useState<FinanceMerchant[]>([]);
  const [merchantsLoaded, setMerchantsLoaded] = useState(false);
  const [localFilters, setLocalFilters] = useState<TransactionFilters>({});
  const [searchDraft, setSearchDraft] = useState(filters.q ?? "");

  const merged = useMemo(
    () => ({ ...filters, ...localFilters }),
    [filters, localFilters],
  );

  const q = merged.q ?? "";
  const accountId = merged.accountId ?? "";
  const entityId = merged.entityId ?? "";
  const categoryId = merged.categoryId ?? "";
  const inboxOnly = Boolean(merged.inboxOnly);
  const spendOnly = Boolean(merged.spendOnly);
  const groupId = merged.groupId ?? "";
  const groupName = merged.groupName ?? "";
  const year = merged.year ?? "";
  const month = merged.month ?? "";
  const from = merged.from ?? "";
  const to = merged.to ?? "";

  const isDrilldown = Boolean(
    filters.spendOnly ||
      filters.entityId ||
      filters.q ||
      filters.categoryId ||
      filters.groupId ||
      filters.groupName ||
      filters.inboxOnly ||
      filters.from ||
      filters.to,
  );
  const showAccountPicker = !accountId && !isDrilldown;

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    setLocalFilters({});
  }, [
    filters.accountId,
    filters.entityId,
    filters.categoryId,
    filters.groupId,
    filters.groupName,
    filters.inboxOnly,
    filters.from,
    filters.to,
    filters.q ]);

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
        accountId: next.accountId });
    },
    [onFiltersChange],
  );

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) ?? null,
    [accounts, accountId],
  );
  const archivedAccount = archived.find((a) => a.id === accountId);

  const queryKey = useMemo(
    () =>
      [
        q,
        accountId,
        entityId,
        spendOnly ? "1" : "",
        categoryId,
        inboxOnly ? "1" : "",
        groupId,
        groupName,
        year,
        month,
        from,
        to ].join("|"),
    [
      q,
      accountId,
      entityId,
      spendOnly,
      categoryId,
      inboxOnly,
      groupId,
      groupName,
      year,
      month,
      from,
      to ],
  );

  const buildParams = useCallback(
    (cursor?: string | null) => {
      const p = new URLSearchParams();
      if (q.trim()) p.set("q", q.trim());
      if (accountId) p.set("accountId", accountId);
      if (entityId) p.set("entityId", entityId);
      if (categoryId) p.set("categoryId", categoryId);
      if (inboxOnly) p.set("inboxOnly", "1");
      if (spendOnly) p.set("spendOnly", "1");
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
      spendOnly,
      q,
      accountId,
      entityId,
      categoryId,
      inboxOnly,
      groupId,
      groupName,
      year,
      month,
      from,
      to ],
  );

  const setParam = (
    key: Exclude<keyof TransactionFilters, "spendOnly">,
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
        if (!cancelled) {
          setAccounts(payload.accounts);
          setArchived(payload.archivedAccounts ?? []);
        }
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
  }, [showAccountPicker, accountId, refreshKey, revision]);

  useEffect(() => {
    requestVersion.current++;
    setLoadingMore(false);
    const keepRows = loaded.current.key === queryKey && loaded.current.count > 0;
    if (!keepRows) {
      loaded.current = { key: queryKey, count: 0 };
      setNextCursor(null);
      setHasMore(false);
      setItems([]);
    }
    if (showAccountPicker || offline) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    (async () => {
      setLoading(!keepRows);
      setRefreshing(true);
      setError(null);
      try {
        const payload = await refreshRegister(buildParams(), Math.max(50, loaded.current.count), signal);
        if (signal.aborted) return;
        loaded.current.count = payload.items.length;
        setStale(false);
        setBankNotice(payload.freshness?.staleItemCount
          ? formatPlaidFreshnessLabel(payload.freshness, { formatDistance: date => date.toLocaleDateString() })
          : null);
        setItems(payload.items);
        if (payload.filterOptions) setFilterOptions(payload.filterOptions);
        setNextCursor(payload.nextCursor);
        setHasMore(Boolean(payload.hasMore));
      } catch (err) {
        if (!signal.aborted) {
          setStale(true);
          setError(
            err instanceof Error
              ? err.message
              : "Could not load transactions.",
          );
        }
      } finally {
        if (!signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    })();
    return () => controller.abort();
  }, [buildParams, queryKey, showAccountPicker, refreshKey, revision, offline]);

  useEffect(() => {
    setLearnMerchant(false);
    setConflict(false);
    if (!detail) return;
    setDetailCategoryId(detail.category?.id ?? "");
    setDetailMerchantId(detail.merchant?.id ?? "");
    setDetailBillId(detail.billId ?? detail.bill?.id ?? "");
    setDetailWhy(detail.why ?? "");
    setDetailCounterpartyId(detail.counterpartyAccount?.id ?? "");
  }, [detail]);

  useEffect(() => {
    if (!detail) return;
    if (merchantsLoaded) return;
    let cancelled = false;
    void fetchMerchants()
      .then((payload) => {
        if (!cancelled) {
          setMerchants(payload.merchants);
          setMerchantsLoaded(true);
        }
      })
      .catch(() => {
        /* picker still usable with empty list */
      });
    return () => {
      cancelled = true;
    };
  }, [detail, merchantsLoaded]);

  useEffect(() => {
    setMerchantsLoaded(false);
  }, [refreshKey]);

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
    const version = requestVersion.current;
    setLoadingMore(true);
    setError(null);
    try {
      const payload = await fetchTransactions(buildParams(nextCursor), {
        includeMeta: false,
      });
      if (version !== requestVersion.current) return;
      loaded.current.count += payload.items.length;
      setItems((prev) => [...prev, ...payload.items]);
      setNextCursor(payload.nextCursor);
      setHasMore(Boolean(payload.hasMore));
    } catch (err) {
      if (version === requestVersion.current) {
        setError(err instanceof Error ? err.message : "Could not load more.");
      }
    } finally {
      if (version === requestVersion.current) setLoadingMore(false);
    }
  };

  const selectedCategory = filterOptions?.categories.find(c => c.id === detailCategoryId);
  const canLearn = Boolean(detail && selectedCategory && detailCategoryId !== detail.category?.id &&
    selectedCategory.slug !== "uncategorized" && !isTransferCategory(selectedCategory.slug) &&
    !detailCounterpartyId && (detailMerchantId || (!detail.merchant && detail.memo?.trim())));
  const saveBlocked = offline || stale || conflict || busyId !== null || !detail?.revision;

  const saveEdit = async (row: RegisterTransaction, changes: Parameters<typeof patchTransaction>[1]) => {
    if (saveBlocked) return;
    setBusyId(row.id);
    setError(null);
    setNotice("");
    try {
      const { item } = await patchTransaction(row.id, { ...changes, expectedRevision: row.revision });
      const updated = { ...row, ...item, amountLabel: row.amountLabel };
      const params = buildParams();
      if (loaded.current.key === queryKey) {
        setItems(prev => patchRegisterRows(prev, updated, params));
        setNotice(!stillInRegister(updated, params) ? "Saved. This transaction no longer matches these filters."
          : changes.learnMerchant ? "Saved and updated the merchant default." : "Saved.");
      }
      setDetail(prev => prev?.id === row.id ? updated : prev);
      if (changes.learnMerchant) setMerchantsLoaded(false);
      setRevision(value => value + 1);
      router.refresh();
    } catch (err) {
      if (err instanceof RegisterConflict) setConflict(true);
      setError(err instanceof Error ? err.message : "Could not update this transaction.");
    } finally {
      setBusyId(null);
    }
  };

  const onSaveDetail = async () => {
    if (!detail || !detailDirty) return;
    const changes: Parameters<typeof patchTransaction>[1] = {};
    if (detailCategoryId !== (detail.category?.id ?? "")) changes.categoryId = detailCategoryId || null;
    if (detailMerchantId !== (detail.merchant?.id ?? "")) changes.merchantId = detailMerchantId || null;
    if (detailBillId !== (detail.billId ?? detail.bill?.id ?? "")) changes.billId = detailBillId || null;
    if (detailWhy.trim() !== (detail.why ?? "").trim()) changes.why = detailWhy.trim() || null;
    if (detailCounterpartyId !== (detail.counterpartyAccount?.id ?? "")) {
      changes.counterpartyAccountId = detailCounterpartyId || null;
    }
    if (canLearn && learnMerchant) changes.learnMerchant = true;
    await saveEdit(detail, changes);
  };

  const detailDirty =
    detail !== null &&
    (detailCategoryId !== (detail.category?.id ?? "") ||
      detailMerchantId !== (detail.merchant?.id ?? "") ||
      detailBillId !== (detail.billId ?? detail.bill?.id ?? "") ||
      detailWhy.trim() !== (detail.why ?? "").trim() ||
      detailCounterpartyId !== (detail.counterpartyAccount?.id ?? ""));

  const reviewReason = offline ? "Reconnect to edit or review this transaction."
    : stale || conflict || !detail?.revision ? "Reload the register before editing or reviewing."
    : detailDirty ? "Save changes before reviewing."
    : detail.status !== "cleared" ? reviewBlockReason(detail) : null;
  const reload = () => {
    setDetail(null);
    setNotice("");
    setRevision(value => value + 1);
    router.refresh();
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
        ) : accounts.length === 0 && archived.length === 0 && !error ? (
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
 <div className="text-[10px] text-muted-foreground">
                        {account.balanceWarning ?? "Balance"}
                      </div>
                    </div>
                  </div>
                </button>
              </li>
            ))}
            {archived.map((account) => (
              <li key={account.id}>
                <button
                  type="button"
                  className="w-full rounded-lg border px-4 py-3 text-left text-sm hover:bg-muted/40"
                  onClick={() => selectAccount(account.id)}
                >
                  {account.name} · {account.entityName} · Archived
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
            {selectedAccount?.name ?? archivedAccount?.name ?? "Accounts"}
          </h1>
 <p className="text-sm text-muted-foreground">
            {archivedAccount ? "Archived · history only" : selectedAccount
              ? [selectedAccount.balanceLabel, selectedAccount.institutionName ?? selectedAccount.sourceLabel,
                  selectedAccount.balanceWarning].filter(Boolean).join(" · ")
              : "Search and filter this register."}
          </p>
          {spendOnly ? (
            <p className="text-xs text-muted-foreground">
              Spend · posted USD transactions only
              {onFiltersChange ? (
                <button className="ml-2 underline" type="button" onClick={() => pushFilters({
                  accountId: merged.accountId,
                  entityId: merged.entityId,
                  from: merged.from,
                  to: merged.to,
                })}>
                  Show full register
                </button>
              ) : null}
            </p>
          ) : null}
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
          {!categoryId && !groupId && !groupName && onFiltersChange ? <button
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
          </button> : null}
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
            Before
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
              {(accounts.length || archived.length
                ? [...accounts, ...archived]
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
      {bankNotice && !offline && !loading && <p className="text-xs text-muted-foreground">{bankNotice}</p>}
      {offline || stale ? (
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          {offline ? "Offline. Reconnect for current transactions." : "The register may be out of date."}
          {!offline && <Button variant="outline" size="sm" disabled={refreshing} onClick={reload}>Retry</Button>}
        </div>
      ) : null}

      {loading ? (
 <div className="flex items-center gap-2 text-sm text-muted-foreground">
 <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
          Loading transactions…
        </div>
      ) : items.length === 0 && !error && !offline && !stale ? (
 <p className="text-sm text-muted-foreground">No transactions match.</p>
      ) : (
 <div className="flex flex-col gap-4">
          {sections.map((section) => (
            <section key={section.dayKey}>
 <h2 className="mb-1 px-1 text-xs font-semibold text-muted-foreground">
                {section.label}
              </h2>
 <ul className="divide-y rounded-lg border bg-card">
                {section.rows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
 className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-muted/30"
                      onClick={() => { setNotice(""); setDetail(row); }}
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
                            Estimated balance {row.balanceAfterLabel}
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
          disabled={loadingMore || refreshing || offline || stale || busyId !== null}
          onClick={() => void loadMore()}
        >
          {loadingMore ? "Loading…" : "Load more"}
        </Button>
      ) : null}

      <Sheet
        open={detail !== null}
        onOpenChange={(open) => {
          if (!open && !busyId) {
            if (conflict) reload();
            else setDetail(null);
          }
        }}
      >
 <SheetContent side="right" className="sm:max-w-md">
          {detail ? (
            <>
              <SheetHeader>
                <SheetTitle>{detail.memo || "Untitled"}</SheetTitle>
                <SheetDescription>
                  {new Date(detail.date).toLocaleDateString("en-US", {
                    timeZone: "UTC",
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric" })}
                  {detail.account?.name ? ` · ${detail.account.name}` : ""}
                </SheetDescription>
              </SheetHeader>
 <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4">
                <div>
 <div className="text-xs text-muted-foreground">Amount</div>
                  <div
 className={`text-2xl font-semibold tabular-nums ${amountClass(detail.amount)}`}
                  >
                    {detail.amountLabel}
                  </div>
                  {accountId && detail.balanceAfterLabel ? (
 <div className="mt-1 text-sm text-muted-foreground">
                      Estimated balance {detail.balanceAfterLabel}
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
                    onChange={(e) => { setLearnMerchant(false); setDetailMerchantId(e.target.value); }}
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
 <span className="text-xs text-muted-foreground">Category</span>
                  <select
 className="h-9 rounded-md border bg-background px-3 text-sm"
                    value={detailCategoryId}
                    disabled={busyId === detail.id}
                    onChange={(e) => {
                      const id = e.target.value;
                      setDetailCategoryId(id);
                      setLearnMerchant(false);
                      if (!isTransferCategory(filterOptions?.categories.find(c => c.id === id)?.slug)) {
                        setDetailCounterpartyId("");
                      }
                    }}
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
                {canLearn && (
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" checked={learnMerchant} className="mt-1"
                      disabled={saveBlocked} onChange={e => setLearnMerchant(e.target.checked)} />
                    <span>Also set this as the default for future purchases from {merchants.find(m => m.id === detailMerchantId)?.name ?? detail.memo}.</span>
                  </label>
                )}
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
                    onChange={(e) => {
                      const id = e.target.value;
                      setDetailCounterpartyId(id);
                      setLearnMerchant(false);
                      const target = filterOptions?.accounts.find(a => a.id === id);
                      const slug = target?.type === "credit" ? "credit-card-payments" : "transfers";
                      setDetailCategoryId(id ? filterOptions?.categories.find(c => c.slug === slug)?.id ?? "" : "");
                    }}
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
                {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
                {notice && !detailDirty && <p role="status" className="text-sm">{notice}</p>}
                {!offline && (conflict || stale || !detail.revision) && (
                  <Button variant="outline" onClick={reload}>Discard draft and reload</Button>
                )}
                <p className="text-xs text-muted-foreground">
                  {reviewReason ?? "Review does not verify a bank statement."}
                </p>
                <Button
                  variant={
                    detail.status === "cleared" ? "secondary" : "outline"
                  }
                  disabled={saveBlocked || Boolean(reviewReason)}
                  onClick={() => void saveEdit(detail, { reconcile: detail.status !== "cleared" })}
                >
                  {detail.status === "cleared" ? "Undo review" : "Mark reviewed"}
                </Button>
                <Button
                  disabled={saveBlocked || !detailDirty}
                  onClick={() => void onSaveDetail()}
                >
                  {busyId === detail.id ? "Saving…" : canLearn && learnMerchant ? "Save and update default" : "Save transaction"}
                </Button>
              </SheetFooter>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
