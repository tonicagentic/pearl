"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon } from "@/components/ui/icons";

import { FinancesOnboarding } from "@/components/finances/finances-onboarding";
import { SpendBillsSection } from "@/components/finances/spend-bills-section";
import { SpendCategoryList } from "@/components/finances/spend-category-list";
import {
  bankSyncNotice,
  fetchAccounts,
  fetchSpendSummary,
  hasFinanceHistory,
  isBankPending,
  syncAllPlaidFeeds,
  type ArchivedAccount,
  type BankFeed,
  type FinanceAccount,
  type TransactionFilters,
} from "@/components/finances/api";
import { buildSpendSankeyGraph } from "@/lib/finance/spend-sankey";
import type { MonthSpendSummary } from "@/lib/finance/spend-summary";
import { reportMonth } from "@/lib/finance/report-policy";
import {
  PLAID_OPEN_SYNC_DEBOUNCE_MS,
  buildPlaidFeedsFreshness,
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
const BudgetPanel = dynamic(
  () => import("@/components/finances/budget-panel").then((m) => m.BudgetPanel),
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
  | "budget"
  | "income"
  | "plan"
  | "accounts"
  | "review";

const TABS: readonly { readonly key: FinancesTab; readonly label: string }[] = [
  { key: "spend", label: "Spend" },
  { key: "budget", label: "Budget" },
  { key: "income", label: "Income" },
  { key: "plan", label: "Plan" },
  { key: "accounts", label: "Accounts" },
  { key: "review", label: "Review" },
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
    spendOnly: params.get("spendOnly") === "1" || undefined,
    accountId: params.get("accountId") ?? undefined,
    entityId: params.get("entityId") ?? undefined,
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
  if (raw === "reconcile") return "review";
  // Former Tax tab folded into Income.
  if (raw === "tax") return "income";
  if (!TAB_KEYS.has(raw)) return null;
  return raw as FinancesTab;
}

function monthFilterBounds(year: number, month: number) {
  const { start, end } = reportMonth(year, month);
  return {
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
    year: String(year),
    month: String(month),
  };
}

let lastOpenSyncAt = 0;

/** One Finances view with in-place tabs (project / goal style). */
export function FinancesHub({
  initialTab = "spend",
  initialAccounts,
  initialArchivedAccounts,
  initialFeeds,
  initialSpend = null,
  initialYear,
  initialMonth,
}: {
  readonly initialTab?: FinancesTab;
  readonly initialAccounts?: readonly FinanceAccount[];
  readonly initialArchivedAccounts?: readonly ArchivedAccount[];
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
  const [reviewAccountId, setReviewAccountId] = useState(
    urlTab === "review" ? searchParams.get("accountId") ?? "" : "",
  );
  const [ledgerVersion, setLedgerVersion] = useState(0);
  const entityId = searchParams.get("entityId")?.trim() || undefined;
  const urlAccount = searchParams.get("spendAccountId") ?? (urlTab === "spend" ? searchParams.get("accountId") : null) ?? "";
  const [spendAccountId, setSpendAccountId] = useState(urlAccount);
  const [summary, setSummary] = useState<MonthSpendSummary | null>(
    () => !entityId && !spendAccountId && initialYear === year && initialMonth === month ? initialSpend : null,
  );
  const [loadingSpend, setLoadingSpend] = useState(false);
  const [spendError, setSpendError] = useState<string | null>(null);
  const [spendAccounts, setSpendAccounts] = useState<(FinanceAccount | ArchivedAccount)[]>(
    () => [...seededAccounts, ...(initialArchivedAccounts ?? [])],
  );
  const [hasHistory, setHasHistory] = useState<boolean | null>(() =>
    initialAccounts ? hasFinanceHistory(seededAccounts, seededFeeds, initialArchivedAccounts) : null,
  );
  const [feeds, setFeeds] = useState(seededFeeds);
  const [accountError, setAccountError] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const [failedFeeds, setFailedFeeds] = useState(0);
  const [updatingFeeds, setUpdatingFeeds] = useState(false);
  const [classificationQueued, setClassificationQueued] = useState(false);
  const spendRequest = useRef(0);
  const accountsRefreshInFlight = useRef<Promise<{
    accounts: FinanceAccount[];
    archivedAccounts: ArchivedAccount[];
    feeds: BankFeed[];
    sandbox: boolean;
  } | null> | null>(null);
  const skipInitialSpendFetchRef = useRef(
    Boolean(
      initialSpend &&
        urlTab === "spend" && !entityId && !spendAccountId &&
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
    if (nextTab) {
      setTab((prev) => (prev === nextTab ? prev : nextTab));
    }
    setSpendAccountId((prev) => (prev === urlAccount ? prev : urlAccount));
    if (nextTab === "review") {
      const nextReviewId = searchParams.get("accountId") ?? "";
      setReviewAccountId((prev) => (prev === nextReviewId ? prev : nextReviewId));
    }
    if (searchParams.get("year") || searchParams.get("month")) {
      const ym = parseYearMonthParam(
        searchParams.get("year"),
        searchParams.get("month"),
      );
      setYear((prev) => (prev === ym.year ? prev : ym.year));
      setMonth((prev) => (prev === ym.month ? prev : ym.month));
    }
    if (
      nextTab === "accounts" ||
      searchParams.has("categoryId") ||
      searchParams.has("from") ||
      searchParams.has("inboxOnly")
    ) {
      setTxnFilters(
        (prev) => {
          const next = filtersFromSearchParams(
            new URLSearchParams(searchParams.toString()),
          );
          const prevJson = JSON.stringify(prev);
          const nextJson = JSON.stringify(next);
          return prevJson === nextJson ? prev : next;
        },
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
  }, [searchParams, urlAccount]);

  const loadSpend = useCallback(
    async (y: number, m: number, accountId: string) => {
      const version = ++spendRequest.current;
      setLoadingSpend(true);
      setSpendError(null);
      try {
        const data = await fetchSpendSummary(y, m, accountId || undefined, entityId);
        if (version === spendRequest.current) setSummary(data);
      } catch (err) {
        if (version !== spendRequest.current) return;
        setSpendError(
          err instanceof Error ? err.message : "Could not load spend.",
        );
      } finally {
        if (version === spendRequest.current) setLoadingSpend(false);
      }
    },
    [entityId],
  );

  const refreshAccounts = useCallback(async () => {
    if (accountsRefreshInFlight.current) {
      return accountsRefreshInFlight.current;
    }
    const run = (async () => {
      try {
        const payload = await fetchAccounts();
        setAccountError(false);
        setSpendAccounts([
          ...payload.accounts,
          ...(payload.archivedAccounts ?? []),
        ]);
        setHasHistory(
          hasFinanceHistory(
            payload.accounts,
            payload.feeds,
            payload.archivedAccounts,
          ),
        );
        setFeeds(payload.feeds);
        return payload;
      } catch {
        setAccountError(true);
        return null;
      } finally {
        accountsRefreshInFlight.current = null;
      }
    })();
    accountsRefreshInFlight.current = run;
    return run;
  }, []);

  const refreshLedger = useCallback(() => {
    setLedgerVersion((v) => v + 1);
    if (tabRef.current === "spend") {
      void loadSpend(yearRef.current, monthRef.current, spendAccountIdRef.current);
    }
  }, [loadSpend]);

  useEffect(() => {
    let cancelled = false;
    let cancelScheduled: (() => void) | undefined;

    const scheduleBackgroundSync = (feeds: BankFeed[]) => {
      if (feeds.length === 0) return;
      if (Date.now() - lastOpenSyncAt < PLAID_OPEN_SYNC_DEBOUNCE_MS) return;
      // Defer Plaid sync until after first paint so RSC data can show first.
      const start = () => {
        if (cancelled) return;
        lastOpenSyncAt = Date.now();
        setUpdatingFeeds(true);
        void syncAllPlaidFeeds({ allowRefresh: false })
          .then((result) => {
            if (cancelled) return;
            setFailedFeeds(result.failCount);
            setClassificationQueued(result.classificationQueued);
            setFeeds(result.feeds);
            return refreshAccounts().then(() => {
              if (!cancelled) refreshLedger();
            });
          })
          .catch(() => {
            if (!cancelled) setSyncError(true);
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
      scheduleBackgroundSync(seededFeeds);
    } else {
      void refreshAccounts().then((payload) => {
        if (cancelled || !payload) return;
        scheduleBackgroundSync(payload.feeds);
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
    if (!hasHistory) return;
    if (skipInitialSpendFetchRef.current) {
      skipInitialSpendFetchRef.current = false;
      return;
    }
    setSummary(null);
    void loadSpend(year, month, spendAccountId);
  }, [tab, year, month, spendAccountId, loadSpend, hasHistory]);

  const graph = useMemo(() => {
    if (!summary) return null;
    return buildSpendSankeyGraph(summary, { accountId: spendAccountId || null, entityId });
  }, [summary, spendAccountId, entityId]);

  const pending = feeds.some(isBankPending);
  useEffect(() => {
    if ((!pending && !classificationQueued) || updatingFeeds) return;
    let cancelled = false;
    let attempts = 0;
    let timer: number;
    const check = async () => {
      if (!document.hidden) {
        const result = await refreshAccounts();
        if (cancelled) return;
        if (result && (classificationQueued || !result.feeds.some(isBankPending))) {
          setClassificationQueued(false);
          refreshLedger();
        }
      }
      if (++attempts < 6) timer = window.setTimeout(check, 5000);
    };
    timer = window.setTimeout(check, 5000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pending, classificationQueued, updatingFeeds, refreshAccounts, refreshLedger]);

  const freshness = buildPlaidFeedsFreshness(feeds);
  const feedNotice = bankSyncNotice(feeds, failedFeeds);

  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const nextDisabled =
    next.year > now.year ||
    (next.year === now.year && next.month > now.month);

  const selectTab = (key: FinancesTab) => {
    setTab(key);
    writeHubUrl({ tab: key, extra: {
      accountId: key === "review" ? reviewAccountId : key === "accounts" ? txnFilters.accountId : undefined,
    } });
  };

  const changeReviewAccount = useCallback((accountId: string) => {
    setReviewAccountId(accountId);
    writeHubUrl({ tab: "review", extra: { accountId } });
  }, [writeHubUrl]);

  const openTransactions = (filters: TransactionFilters = {}) => {
    const bounds = monthFilterBounds(year, month);
    setTxnFilters({
      ...bounds,
      ...filters,
      entityId,
      spendOnly: true,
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
        spendOnly: "1",
        q: filters.q,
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
      accountId: spendAccountId || undefined,
    });
  };

  if (hasHistory === null && accountError) {
    return <button type="button" onClick={() => void refreshAccounts()}>Could not load accounts. Retry</button>;
  }
  if (hasHistory === null) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
        Loading finances…
      </div>
    );
  }

  if (!hasHistory && tab !== "budget") {
    return (
      <div className="flex flex-col gap-4">
        <Link className="self-start text-sm underline" href={`/finances?tab=budget&year=${year}&month=${month}`}>
          Set a budget
        </Link>
        <FinancesOnboarding
          onComplete={() => {
            skipInitialSpendFetchRef.current = false;
            setHasHistory(true);
            void refreshAccounts();
          }}
        />
      </div>
    );
  }

  const inboxSpent = summary?.inboxSpent ?? 0;
  const hasNetCredits = summary?.categories.some((category) => category.amount < 0);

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

      <p role="status" className="text-xs text-muted-foreground">
          {updatingFeeds ? "Checking for available imports… " : null}
          {syncError || accountError ? "Could not refresh. Showing last available data. " : null}
          {!feeds.length && !accountError ? "No connected bank feeds. " : null}
          {feedNotice ? `${feedNotice} ` : null}
          {freshness.itemCount ? freshness.asOf
            ? `${freshness.itemCount > 1 ? "Oldest bank check" : "Bank checked"} ${formatDistanceToNow(new Date(freshness.asOf), { addSuffix: true })}. `
            : "Bank check time unavailable. " : null}
          {freshness.staleItemCount && !feedNotice ? "Bank data may be stale. " : null}
          <Link href="/settings/money/bank-feeds" className="underline">Bank feeds</Link>
      </p>

      {tab === "spend" ? (
        <div className="flex flex-col gap-6">
          <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-lg font-semibold">Spend</h1>
              <p className="text-sm text-muted-foreground">
                {monthLabel(year, month)}
                {entityId ? ` · ${spendAccounts.find(a => a.entityId === entityId)?.entityName ?? "Filtered entity"}` : null}
                {summary ? ` · net spend ${summary.totalSpentLabel} · posted USD` : null}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-sm">
                <span className="sr-only">Account</span>
                <select
                  className="h-8 max-w-[14rem] rounded-md border bg-background px-2 text-sm"
                  value={spendAccountId}
                  onChange={(e) => {
                    setSpendAccountId(e.target.value);
                    writeHubUrl({ extra: { spendAccountId: e.target.value, accountId: undefined } });
                  }}
                  aria-label="Filter spend by account"
                >
                  <option value="">All accounts</option>
                  {spendAccounts.filter(a => !entityId || a.entityId === entityId).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}{"balance" in a ? "" : " · Archived"}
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

          {summary && inboxSpent !== 0 ? (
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
                  onClick={() => selectTab("review")}
                  className="inline-flex h-8 items-center rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground"
                >
                  Open review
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
              {graph && graph.nodes.length > 0 && !hasNetCredits ? (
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
              ) : null}
              {summary.categories.length ? (
                <SpendCategoryList summary={summary} accountId={spendAccountId} entityId={entityId} />
              ) : (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  {feedNotice || accountError || syncError
                    ? "No categorized spending in the available data for this month."
                    : inboxSpent !== 0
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

      {tab === "budget" ? (
        <BudgetPanel
          key={`${year}-${month}`}
          year={year}
          month={month}
          refreshKey={ledgerVersion}
          onMonthChange={(period) => {
            setYear(period.year);
            setMonth(period.month);
            writeHubUrl(period);
          }}
        />
      ) : null}

      {tab === "income" ? (
        <IncomePanel refreshKey={ledgerVersion} initialYear={year} entityId={entityId}
          accountId={urlTab === "income" ? searchParams.get("accountId") || undefined : undefined} />
      ) : null}

      {tab === "plan" ? <PlanPanel /> : null}

      {tab === "accounts" ? (
        <TransactionsRegister
          refreshKey={ledgerVersion}
          filters={txnFilters}
          onFiltersChange={(next) => {
            setTxnFilters(next);
            writeHubUrl({
              tab: "accounts",
              extra: {
                from: next.from,
                to: next.to,
                accountId: next.accountId,
                entityId: next.entityId,
                categoryId: next.categoryId,
                inboxOnly: next.inboxOnly ? "1" : undefined,
                spendOnly: next.spendOnly ? "1" : undefined,
                groupId: next.groupId,
                groupName: next.groupName,
                q: next.q,
              },
            });
          }}
        />
      ) : null}

      {tab === "review" ? (
        <ReconcilePanel
          key={reviewAccountId}
          accountId={reviewAccountId}
          onAccountIdChange={changeReviewAccount}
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
