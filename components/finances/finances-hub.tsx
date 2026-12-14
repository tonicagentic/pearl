"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon } from "@/components/ui/icons";

import { FinancesOnboarding } from "@/components/finances/finances-onboarding";
import { SpendBillsSection } from "@/components/finances/spend-bills-section";
import { SpendCategoryList } from "@/components/finances/spend-category-list";
import {
  fetchAccounts,
  fetchSpendSummary,
  runFinanceClassify,
  syncAllPlaidFeeds,
  type BankFeed,
  type FinanceAccount,
  type PlaidFeedsFreshness,
  type TransactionFilters,
} from "@/components/finances/api";
import { buildSpendSankeyGraph } from "@/lib/finance/spend-sankey";
import type { MonthSpendSummary } from "@/lib/finance/spend-summary";
import { monthBounds } from "@/lib/finance/money";
import {
  PLAID_OPEN_SYNC_DEBOUNCE_MS,
  buildPlaidFeedsFreshness,
  formatPlaidFreshnessLabel,
} from "@/lib/finance/plaid-freshness";
import { cn } from "@/lib/utils";

const SpendSankey = dynamic(
  () =>
    import("@/components/finances/spend-sankey").then((m) => m.SpendSankey),
  { ssr: false },
);
const IncomePanel = dynamic(
  () =>
    import("@/components/finances/income-panel").then((m) => m.IncomePanel),
  { ssr: false },
);
const PlanPanel = dynamic(
  () => import("@/components/finances/plan-panel").then((m) => m.PlanPanel),
  { ssr: false },
);
const TransactionsRegister = dynamic(
  () =>
    import("@/components/finances/transactions-register").then(
      (m) => m.TransactionsRegister,
    ),
  { ssr: false },
);
const ReconcilePanel = dynamic(
  () =>
    import("@/components/finances/reconcile-panel").then(
      (m) => m.ReconcilePanel,
    ),
  { ssr: false },
);

export type FinancesTab =
  | "spend"
  | "income"
  | "plan"
  | "accounts"
  | "reconcile";

const TABS: readonly { readonly key: FinancesTab; readonly label: string }[] = [
  { key: "spend", label: "Spend" },
  { key: "income", label: "Income" },
  { key: "plan", label: "Plan" },
  { key: "accounts", label: "Accounts" },
  { key: "reconcile", label: "Reconcile" },
] as const;

const TAB_KEYS = new Set<string>(TABS.map((t) => t.key));

function currentYearMonth(d = new Date()) {
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function shiftMonth(year: number, month: number, delta: number) {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function monthLabel(year: number, month: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(new Date(year, month - 1, 1));
}

function parseYearMonthParam(
  yearRaw: string | null,
  monthRaw: string | null,
): { year: number; month: number } {
  const now = currentYearMonth();
  const yearNum = Number(yearRaw);
  const monthNum = Number(monthRaw);
  const year =
    Number.isFinite(yearNum) && yearNum >= 2000 && yearNum <= 2100
      ? Math.trunc(yearNum)
      : now.year;
  const month =
    Number.isFinite(monthNum) && monthNum >= 1 && monthNum <= 12
      ? Math.trunc(monthNum)
      : now.month;
  return { year, month };
}

function filtersFromSearchParams(
  params: URLSearchParams,
): TransactionFilters {
  return {
    q: params.get("q") ?? undefined,
    accountId: params.get("accountId") ?? undefined,
    categoryId: params.get("categoryId") ?? undefined,
    inboxOnly: params.get("inboxOnly") === "1" ? true : undefined,
    groupId: params.get("groupId") ?? undefined,
    groupName: params.get("groupName") ?? undefined,
    year: params.get("year") ?? undefined,
    month: params.get("month") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
  };
}

function filtersFromHref(href: string): TransactionFilters {
  const q = href.includes("?") ? href.slice(href.indexOf("?") + 1) : "";
  return filtersFromSearchParams(new URLSearchParams(q));
}

function parseTab(raw: string | null): FinancesTab | null {
  if (!raw) return null;
  // Legacy deep links used `transactions`; Tasks tab was removed.
  if (raw === "transactions") return "accounts";
  // Former Tax tab folded into Income.
  if (raw === "tax") return "income";
  if (!TAB_KEYS.has(raw)) return null;
  return raw as FinancesTab;
}

function freshnessFromFeeds(feeds: BankFeed[]): PlaidFeedsFreshness {
  return buildPlaidFeedsFreshness(feeds);
}

function monthFilterBounds(year: number, month: number) {
  const { start, end } = monthBounds(year, month);
  return {
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
    year: String(year),
    month: String(month),
  };
}

let lastOpenSyncAt = 0;
let lastInboxClassifyAt = 0;

/** One Finances view with in-place tabs (project / goal style). */
export function FinancesHub({
  initialTab = "spend",
  initialAccounts,
  initialFeeds,
  initialSpend = null,
  initialYear,
  initialMonth,
}: {
  readonly initialTab?: FinancesTab;
  readonly initialAccounts?: readonly FinanceAccount[];
  readonly initialFeeds?: readonly BankFeed[];
  readonly initialSpend?: MonthSpendSummary | null;
  readonly initialYear?: number;
  readonly initialMonth?: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const now = currentYearMonth();
  const seededAccounts = initialAccounts ? [...initialAccounts] : [];
  const seededFeeds = initialFeeds ? [...initialFeeds] : [];

  const urlYearMonth = parseYearMonthParam(
    searchParams.get("year") ??
      (initialYear != null ? String(initialYear) : null),
    searchParams.get("month") ??
      (initialMonth != null ? String(initialMonth) : null),
  );
  const urlTab = parseTab(searchParams.get("tab")) ?? initialTab;

  const [tab, setTab] = useState<FinancesTab>(urlTab);
  const [year, setYear] = useState(urlYearMonth.year);
  const [month, setMonth] = useState(urlYearMonth.month);
  const [txnFilters, setTxnFilters] = useState<TransactionFilters>(() =>
    filtersFromSearchParams(new URLSearchParams(searchParams.toString())),
  );
  const [reconcileAccountId, setReconcileAccountId] = useState("");
  const [summary, setSummary] = useState<MonthSpendSummary | null>(
    () => initialSpend,
  );
  const [loadingSpend, setLoadingSpend] = useState(false);
  const [spendError, setSpendError] = useState<string | null>(null);
  const [spendAccountId, setSpendAccountId] = useState("");
  const [spendAccounts, setSpendAccounts] =
    useState<FinanceAccount[]>(seededAccounts);
  const [hasFeeds, setHasFeeds] = useState<boolean | null>(() =>
    initialFeeds ? seededFeeds.length > 0 : null,
  );
  const [freshness, setFreshness] = useState<PlaidFeedsFreshness | null>(() =>
    seededFeeds.length > 0 ? freshnessFromFeeds(seededFeeds) : null,
  );
  const [updatingFeeds, setUpdatingFeeds] = useState(false);
  const [classifyingInbox, setClassifyingInbox] = useState(false);
  const skipInitialSpendFetchRef = useRef(
    Boolean(
      initialSpend &&
        urlYearMonth.year === (initialYear ?? urlYearMonth.year) &&
        urlYearMonth.month === (initialMonth ?? urlYearMonth.month),
    ),
  );
  const yearRef = useRef(year);
  const monthRef = useRef(month);
  const spendAccountIdRef = useRef(spendAccountId);
  const tabRef = useRef(tab);
  const syncingUrlRef = useRef(false);
  yearRef.current = year;
  monthRef.current = month;
  spendAccountIdRef.current = spendAccountId;
  tabRef.current = tab;

  const writeHubUrl = useCallback(
    (next: {
      tab?: FinancesTab;
      year?: number;
      month?: number;
      extra?: Record<string, string | undefined>;
    }) => {
      const p = new URLSearchParams(searchParams.toString());
      const nextTab = next.tab ?? tabRef.current;
      const nextYear = next.year ?? yearRef.current;
      const nextMonth = next.month ?? monthRef.current;
      p.set("tab", nextTab);
      p.set("year", String(nextYear));
      p.set("month", String(nextMonth));
      if (next.extra) {
        for (const [key, value] of Object.entries(next.extra)) {
          if (value == null || value === "") p.delete(key);
          else p.set(key, value);
        }
      }
      syncingUrlRef.current = true;
      router.replace(`${pathname}?${p.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  // Honor deep links when the query string changes (category back-link, etc.).
  useEffect(() => {
    if (syncingUrlRef.current) {
      syncingUrlRef.current = false;
      return;
    }
    const nextTab = parseTab(searchParams.get("tab"));
    if (nextTab) setTab(nextTab);
    if (searchParams.get("year") || searchParams.get("month")) {
      const ym = parseYearMonthParam(
        searchParams.get("year"),
        searchParams.get("month"),
      );
      setYear(ym.year);
      setMonth(ym.month);
    }
    if (
      nextTab === "accounts" ||
      searchParams.has("categoryId") ||
      searchParams.has("from") ||
      searchParams.has("inboxOnly")
    ) {
      setTxnFilters(
        filtersFromSearchParams(new URLSearchParams(searchParams.toString())),
      );
      if (!nextTab && searchParams.has("categoryId")) {
        // Keep current tab; category pages are separate routes.
      } else if (
        searchParams.get("tab") === "accounts" ||
        searchParams.get("tab") === "transactions" ||
        (searchParams.has("from") &&
          (searchParams.get("tab") === "accounts" ||
            searchParams.get("tab") === "transactions"))
      ) {
        setTab("accounts");
      }
    }
  }, [searchParams]);

  const loadSpend = useCallback(
    async (y: number, m: number, accountId: string) => {
      setLoadingSpend(true);
      setSpendError(null);
      try {
        const data = await fetchSpendSummary(y, m, accountId || undefined);
        setSummary(data);
      } catch (err) {
        setSpendError(
          err instanceof Error ? err.message : "Could not load spend.",
        );
      } finally {
        setLoadingSpend(false);
      }
    },
    [],
  );

  const maybeClassifyDirtyInbox = useCallback(
    async (accounts: FinanceAccount[]) => {
      const inboxCount = accounts.reduce((s, a) => s + (a.inboxCount ?? 0), 0);
      if (inboxCount <= 0) return;
      const nowMs = Date.now();
      if (nowMs - lastInboxClassifyAt < PLAID_OPEN_SYNC_DEBOUNCE_MS) return;
      lastInboxClassifyAt = nowMs;
      setClassifyingInbox(true);
      try {
        await runFinanceClassify();
        await refreshAccountsRef.current?.();
        if (tabRef.current === "spend") {
          void loadSpend(
            yearRef.current,
            monthRef.current,
            spendAccountIdRef.current,
          );
        }
      } catch {
        /* classify is best-effort on open */
      } finally {
        setClassifyingInbox(false);
      }
    },
    [loadSpend],
  );

  const refreshAccountsRef = useRef<
    (() => Promise<{ accounts: FinanceAccount[]; feeds: BankFeed[] } | null>) | null
  >(null);

  const refreshAccounts = useCallback(async () => {
    try {
      const payload = await fetchAccounts();
      setSpendAccounts(payload.accounts);
      setHasFeeds(payload.feeds.length > 0);
      setFreshness(
        payload.feeds.length > 0 ? freshnessFromFeeds(payload.feeds) : null,
      );
      return payload;
    } catch {
      setHasFeeds(false);
      return null;
    }
  }, []);
  refreshAccountsRef.current = refreshAccounts;

  useEffect(() => {
    let cancelled = false;
    let cancelScheduled: (() => void) | undefined;

    const scheduleBackgroundSync = (
      accounts: FinanceAccount[],
      feeds: BankFeed[],
    ) => {
      if (feeds.length === 0) return;
      const nowMs = Date.now();
      if (nowMs - lastOpenSyncAt < PLAID_OPEN_SYNC_DEBOUNCE_MS) {
        void maybeClassifyDirtyInbox(accounts);
        return;
      }
      lastOpenSyncAt = nowMs;
      // Defer Plaid sync until after first paint so RSC data can show first.
      const start = () => {
        if (cancelled) return;
        setUpdatingFeeds(true);
        void syncAllPlaidFeeds({ allowRefresh: false })
          .then((result) => {
            if (cancelled) return;
            setFreshness(result.freshness);
            return refreshAccounts().then((next) => {
              if (cancelled || !next) return;
              if (tabRef.current === "spend") {
                void loadSpend(
                  yearRef.current,
                  monthRef.current,
                  spendAccountIdRef.current,
                );
              }
              return maybeClassifyDirtyInbox(next.accounts);
            });
          })
          .catch(() => {
            /* keep showing last known freshness */
          })
          .finally(() => {
            if (!cancelled) setUpdatingFeeds(false);
          });
      };
      const idleWindow = window as Window & {
        requestIdleCallback?: (
          cb: () => void,
          opts?: { timeout: number },
        ) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof idleWindow.requestIdleCallback === "function") {
        const idleId = idleWindow.requestIdleCallback(start, {
          timeout: 2500,
        });
        cancelScheduled = () => idleWindow.cancelIdleCallback?.(idleId);
        return;
      }
      const timeoutId = window.setTimeout(start, 400);
      cancelScheduled = () => window.clearTimeout(timeoutId);
    };

    if (initialAccounts) {
      scheduleBackgroundSync(seededAccounts, seededFeeds);
    } else {
      void refreshAccounts().then((payload) => {
        if (cancelled || !payload) return;
        scheduleBackgroundSync(payload.accounts, payload.feeds);
      });
    }

    return () => {
      cancelled = true;
      cancelScheduled?.();
    };
    // Mount-once bootstrap: RSC seed or client fetch, then deferred Plaid sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (tab !== "spend") return;
    if (hasFeeds === false) return;
    if (skipInitialSpendFetchRef.current) {
      skipInitialSpendFetchRef.current = false;
      return;
    }
    void loadSpend(year, month, spendAccountId);
  }, [tab, year, month, spendAccountId, loadSpend, hasFeeds]);

  const graph = useMemo(
    () =>
      summary
        ? buildSpendSankeyGraph(summary, {
            accountId: spendAccountId || null,
          })
        : null,
    [summary, spendAccountId],
  );

  const freshnessLabel = useMemo(
    () =>
      formatPlaidFreshnessLabel(
        freshness ?? {
          itemCount: 0,
          asOf: null,
          lastRefreshedAt: null,
          staleItemCount: 0,
          needsReconnectCount: 0,
        },
        {
          updating: updatingFeeds,
          formatDistance: (date) =>
            formatDistanceToNow(date, { addSuffix: true }),
        },
      ),
    [freshness, updatingFeeds],
  );

  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const nextDisabled =
    next.year > now.year ||
    (next.year === now.year && next.month > now.month);

  const selectTab = (key: FinancesTab) => {
    setTab(key);
    if (key === "accounts") {
      const hasTxnScope = Boolean(
        txnFilters.from ||
          txnFilters.to ||
          txnFilters.inboxOnly ||
          txnFilters.categoryId ||
          txnFilters.groupId ||
          txnFilters.groupName ||
          txnFilters.accountId,
      );
      if (!hasTxnScope) {
        const bounds = monthFilterBounds(year, month);
        setTxnFilters({
          ...txnFilters,
          ...bounds,
        });
      }
    }
    writeHubUrl({ tab: key });
  };

  const openTransactions = (filters: TransactionFilters = {}) => {
    const bounds = monthFilterBounds(year, month);
    setTxnFilters({
      ...bounds,
      ...filters,
      year: filters.year ?? bounds.year,
      month: filters.month ?? bounds.month,
    });
    setTab("accounts");
    writeHubUrl({
      tab: "accounts",
      extra: {
        from: filters.from ?? bounds.from,
        to: filters.to ?? bounds.to,
        inboxOnly: filters.inboxOnly ? "1" : undefined,
        categoryId: filters.categoryId,
        accountId: filters.accountId,
        groupId: filters.groupId,
        groupName: filters.groupName,
      },
    });
  };

  const openInboxReview = () => {
    openTransactions({
      ...monthFilterBounds(year, month),
      inboxOnly: true,
    });
  };

  if (hasFeeds === null) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        Loading finances…
      </div>
    );
  }

  if (hasFeeds === false) {
    return (
      <FinancesOnboarding
        onComplete={() => {
          setHasFeeds(true);
          void refreshAccounts().then(() => {
            void loadSpend(year, month, spendAccountId);
          });
        }}
      />
    );
  }

  const inboxSpent = summary?.inboxSpent ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <nav
        className="flex flex-wrap gap-1.5"
        aria-label="Finances"
        role="tablist"
      >
        {TABS.map(({ key, label }) => {
          const selected = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => selectTab(key)}
              className={cn(
                "shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
                selected
                  ? "border border-border/50 bg-muted text-foreground"
                  : "border border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          );
        })}
      </nav>

      {tab === "spend" ? (
        <div className="flex flex-col gap-6">
          <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-lg font-semibold">Spend</h1>
              <p className="text-sm text-muted-foreground">
                {monthLabel(year, month)}
                {summary ? ` · spent ${summary.totalSpentLabel}` : null}
              </p>
              {freshnessLabel ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {freshnessLabel}
                  {classifyingInbox ? " · categorizing inbox…" : null}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-sm">
                <span className="sr-only">Account</span>
                <select
                  className="h-8 max-w-[14rem] rounded-md border bg-background px-2 text-sm"
                  value={spendAccountId}
                  onChange={(e) => setSpendAccountId(e.target.value)}
                  aria-label="Filter spend by account"
                >
                  <option value="">All accounts</option>
                  {spendAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <nav
                className="flex items-center gap-1"
                aria-label="Month navigation"
              >
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => {
                    setYear(prev.year);
                    setMonth(prev.month);
                    writeHubUrl({ year: prev.year, month: prev.month });
                  }}
                  className="inline-flex size-8 items-center justify-center rounded-md border text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <ChevronLeftIcon className="size-4" />
                </button>
                <span className="min-w-[8.5rem] text-center text-sm font-medium tabular-nums">
                  {monthLabel(year, month)}
                </span>
                <button
                  type="button"
                  aria-label="Next month"
                  disabled={nextDisabled}
                  onClick={() => {
                    if (nextDisabled) return;
                    setYear(next.year);
                    setMonth(next.month);
                    writeHubUrl({ year: next.year, month: next.month });
                  }}
                  className="inline-flex size-8 items-center justify-center rounded-md border text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  <ChevronRightIcon className="size-4" />
                </button>
              </nav>
            </div>
          </header>

          {summary && inboxSpent > 0.0001 ? (
            <div className="flex flex-col gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">
                  {summary.inboxSpentLabel}
                </span>{" "}
                still needs a category and is not in the spend total above.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={openInboxReview}
                  className="inline-flex h-8 items-center rounded-md border bg-background px-3 text-sm font-medium hover:bg-muted"
                >
                  Review inbox
                </button>
                <button
                  type="button"
                  onClick={() => selectTab("reconcile")}
                  className="inline-flex h-8 items-center rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground"
                >
                  Run classify
                </button>
              </div>
            </div>
          ) : null}

          {loadingSpend && !summary ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
              Loading spend…
            </div>
          ) : spendError ? (
            <p className="text-sm text-destructive">{spendError}</p>
          ) : summary ? (
            <>
              {graph && graph.nodes.length > 0 ? (
                <>
                  <section className="rounded-lg border bg-card px-3 py-4 sm:px-4">
                    <div className="mb-3 flex items-baseline justify-between gap-3">
                      <h2 className="text-sm font-medium text-muted-foreground">
                        Spend by category
                      </h2>
                      <p className="text-base font-semibold tabular-nums">
                        {summary.totalSpentLabel}
                      </p>
                    </div>
                    <SpendSankey
                      graph={graph}
                      onOpenTransactions={(href) =>
                        openTransactions(filtersFromHref(href))
                      }
                    />
                  </section>
                  <SpendCategoryList summary={summary} />
                </>
              ) : (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  {inboxSpent > 0.0001
                    ? "No categorized spending this month yet."
                    : "No spending this month."}
                </p>
              )}
              <SpendBillsSection
                summary={summary}
                onChanged={() =>
                  void loadSpend(year, month, spendAccountId)
                }
              />
            </>
          ) : null}
        </div>
      ) : null}

      {tab === "income" ? <IncomePanel /> : null}

      {tab === "plan" ? <PlanPanel /> : null}

      {tab === "accounts" ? (
        <TransactionsRegister
          filters={txnFilters}
          onFiltersChange={(next) => {
            setTxnFilters(next);
            writeHubUrl({
              tab: "accounts",
              extra: {
                from: next.from,
                to: next.to,
                accountId: next.accountId,
                categoryId: next.categoryId,
                inboxOnly: next.inboxOnly ? "1" : undefined,
                groupId: next.groupId,
                groupName: next.groupName,
                q: next.q,
              },
            });
          }}
        />
      ) : null}

      {tab === "reconcile" ? (
        <ReconcilePanel
          accountId={reconcileAccountId}
          onAccountIdChange={setReconcileAccountId}
          onClassified={() => {
            void refreshAccounts().then(() => {
              void loadSpend(
                yearRef.current,
                monthRef.current,
                spendAccountIdRef.current,
              );
            });
          }}
        />
      ) : null}
    </div>
  );
}
