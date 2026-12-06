"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon } from "lucide-react";

import { FinancesOnboarding } from "@/components/finances/finances-onboarding";
import { IncomePanel } from "@/components/finances/income-panel";
import { ReconcilePanel } from "@/components/finances/reconcile-panel";
import { SpendBillsSection } from "@/components/finances/spend-bills-section";
import { SpendCategoryList } from "@/components/finances/spend-category-list";
import { SpendSankey } from "@/components/finances/spend-sankey";
import { FinancesTasksPanel } from "@/components/finances/finances-tasks-panel";
import { TaxPanel } from "@/components/finances/tax-panel";
import { TransactionsRegister } from "@/components/finances/transactions-register";
import {
  fetchAccounts,
  fetchSpendSummary,
  syncAllPlaidFeeds,
  type BankFeed,
  type FinanceAccount,
  type PlaidFeedsFreshness,
  type TransactionFilters,
} from "@/components/finances/api";
import { buildSpendSankeyGraph } from "@/lib/finance/spend-sankey";
import type { MonthSpendSummary } from "@/lib/finance/spend-summary";
import {
  PLAID_OPEN_SYNC_DEBOUNCE_MS,
  buildPlaidFeedsFreshness,
  formatPlaidFreshnessLabel,
} from "@/lib/finance/plaid-freshness";
import { cn } from "@/lib/utils";

export type FinancesTab =
  | "spend"
  | "income"
  | "tax"
  | "transactions"
  | "reconcile"
  | "tasks";

const TABS: readonly { readonly key: FinancesTab; readonly label: string }[] = [
  { key: "spend", label: "Spend" },
  { key: "income", label: "Income" },
  { key: "tax", label: "Tax" },
  { key: "transactions", label: "Transactions" },
  { key: "reconcile", label: "Reconcile" },
  { key: "tasks", label: "Tasks" },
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
  if (!raw || !TAB_KEYS.has(raw)) return null;
  return raw as FinancesTab;
}

function freshnessFromFeeds(feeds: BankFeed[]): PlaidFeedsFreshness {
  return buildPlaidFeedsFreshness(feeds);
}

let lastOpenSyncAt = 0;

/** One Finances view with in-place tabs (project / goal style). */
export function FinancesHub({
  initialTab = "spend",
}: {
  readonly initialTab?: FinancesTab;
}) {
  const searchParams = useSearchParams();
  const now = currentYearMonth();

  const urlYearMonth = parseYearMonthParam(
    searchParams.get("year"),
    searchParams.get("month"),
  );
  const urlTab = parseTab(searchParams.get("tab")) ?? initialTab;

  const [tab, setTab] = useState<FinancesTab>(urlTab);
  const [year, setYear] = useState(urlYearMonth.year);
  const [month, setMonth] = useState(urlYearMonth.month);
  const [txnFilters, setTxnFilters] = useState<TransactionFilters>(() =>
    filtersFromSearchParams(new URLSearchParams(searchParams.toString())),
  );
  const [reconcileAccountId, setReconcileAccountId] = useState("");
  const [summary, setSummary] = useState<MonthSpendSummary | null>(null);
  const [loadingSpend, setLoadingSpend] = useState(false);
  const [spendError, setSpendError] = useState<string | null>(null);
  const [spendAccountId, setSpendAccountId] = useState("");
  const [spendAccounts, setSpendAccounts] = useState<FinanceAccount[]>([]);
  const [hasFeeds, setHasFeeds] = useState<boolean | null>(null);
  const [freshness, setFreshness] = useState<PlaidFeedsFreshness | null>(null);
  const [updatingFeeds, setUpdatingFeeds] = useState(false);
  const yearRef = useRef(year);
  const monthRef = useRef(month);
  const spendAccountIdRef = useRef(spendAccountId);
  const tabRef = useRef(tab);
  yearRef.current = year;
  monthRef.current = month;
  spendAccountIdRef.current = spendAccountId;
  tabRef.current = tab;

  // Honor deep links when the query string changes (category back-link, etc.).
  useEffect(() => {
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
      nextTab === "transactions" ||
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
        searchParams.get("tab") === "transactions" ||
        (searchParams.has("from") && searchParams.get("tab") === "transactions")
      ) {
        setTab("transactions");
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

  useEffect(() => {
    let cancelled = false;
    void refreshAccounts().then((payload) => {
      if (cancelled || !payload || payload.feeds.length === 0) return;
      const nowMs = Date.now();
      if (nowMs - lastOpenSyncAt < PLAID_OPEN_SYNC_DEBOUNCE_MS) {
        return;
      }
      lastOpenSyncAt = nowMs;
      setUpdatingFeeds(true);
      void syncAllPlaidFeeds({ allowRefresh: false })
        .then((result) => {
          if (cancelled) return;
          setFreshness(result.freshness);
          return refreshAccounts().then(() => {
            if (!cancelled && tabRef.current === "spend") {
              void loadSpend(
                yearRef.current,
                monthRef.current,
                spendAccountIdRef.current,
              );
            }
          });
        })
        .catch(() => {
          /* keep showing last known freshness */
        })
        .finally(() => {
          if (!cancelled) setUpdatingFeeds(false);
        });
    });
    return () => {
      cancelled = true;
    };
  }, [refreshAccounts, loadSpend]);

  useEffect(() => {
    if (tab !== "spend") return;
    if (hasFeeds === false) return;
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

  const openTransactions = (filters: TransactionFilters = {}) => {
    setTxnFilters(filters);
    setTab("transactions");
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
              onClick={() => setTab(key)}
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
                  }}
                  className="inline-flex size-8 items-center justify-center rounded-md border text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  <ChevronRightIcon className="size-4" />
                </button>
              </nav>
            </div>
          </header>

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
                  No spending this month.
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

      {tab === "tax" ? <TaxPanel /> : null}

      {tab === "transactions" ? (
        <TransactionsRegister
          filters={txnFilters}
          onFiltersChange={setTxnFilters}
        />
      ) : null}

      {tab === "reconcile" ? (
        <ReconcilePanel
          accountId={reconcileAccountId}
          onAccountIdChange={setReconcileAccountId}
        />
      ) : null}

      {tab === "tasks" ? <FinancesTasksPanel /> : null}
    </div>
  );
}
