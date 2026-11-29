"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon } from "lucide-react";

import { ChartOfAccountsPanel } from "@/components/finances/chart-of-accounts-panel";
import { ClassifyPanel } from "@/components/finances/classify-panel";
import { ConnectionsPanel } from "@/components/finances/connections-panel";
import { ReconcilePanel } from "@/components/finances/reconcile-panel";
import { SpendCategoryList } from "@/components/finances/spend-category-list";
import { SpendSankey } from "@/components/finances/spend-sankey";
import { FinancesTasksPanel } from "@/components/finances/finances-tasks-panel";
import { TransactionsRegister } from "@/components/finances/transactions-register";
import {
  fetchAccounts,
  fetchSpendSummary,
  type FinanceAccount,
  type TransactionFilters,
} from "@/components/finances/api";
import { buildSpendSankeyGraph } from "@/lib/finance/spend-sankey";
import type { MonthSpendSummary } from "@/lib/finance/spend-summary";
import { cn } from "@/lib/utils";

export type FinancesTab =
  | "spend"
  | "transactions"
  | "reconcile"
  | "classify"
  | "connections"
  | "accounts"
  | "tasks";

const TABS: readonly { readonly key: FinancesTab; readonly label: string }[] = [
  { key: "spend", label: "Spend" },
  { key: "transactions", label: "Transactions" },
  { key: "reconcile", label: "Reconcile" },
  { key: "classify", label: "Classify" },
  { key: "connections", label: "Connections" },
  { key: "accounts", label: "Chart of accounts" },
  { key: "tasks", label: "Tasks" },
] as const;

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

function filtersFromHref(href: string): TransactionFilters {
  const q = href.includes("?") ? href.slice(href.indexOf("?") + 1) : "";
  const params = new URLSearchParams(q);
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

/** One Finances view with in-place tabs (project / goal style). */
export function FinancesHub({
  initialTab = "spend",
}: {
  readonly initialTab?: FinancesTab;
}) {
  const now = currentYearMonth();
  const [tab, setTab] = useState<FinancesTab>(initialTab);
  const [year, setYear] = useState(now.year);
  const [month, setMonth] = useState(now.month);
  const [txnFilters, setTxnFilters] = useState<TransactionFilters>({});
  const [reconcileAccountId, setReconcileAccountId] = useState("");
  const [summary, setSummary] = useState<MonthSpendSummary | null>(null);
  const [loadingSpend, setLoadingSpend] = useState(false);
  const [spendError, setSpendError] = useState<string | null>(null);
  const [spendAccountId, setSpendAccountId] = useState("");
  const [spendAccounts, setSpendAccounts] = useState<FinanceAccount[]>([]);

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

  useEffect(() => {
    if (tab !== "spend") return;
    let cancelled = false;
    void fetchAccounts()
      .then((payload) => {
        if (!cancelled) setSpendAccounts(payload.accounts);
      })
      .catch(() => {
        /* picker still usable empty */
      });
    return () => {
      cancelled = true;
    };
  }, [tab]);

  useEffect(() => {
    if (tab !== "spend") return;
    void loadSpend(year, month, spendAccountId);
  }, [tab, year, month, spendAccountId, loadSpend]);

  const graph = useMemo(
    () =>
      summary
        ? buildSpendSankeyGraph(summary, {
            accountId: spendAccountId || null,
          })
        : null,
    [summary, spendAccountId],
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

  const openReconcile = (accountId: string) => {
    setReconcileAccountId(accountId);
    setTab("reconcile");
  };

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
          ) : graph && graph.nodes.length > 0 && summary ? (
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
            <p className="py-8 text-center text-sm text-muted-foreground">
              No spending this month.
            </p>
          )}
        </div>
      ) : null}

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

      {tab === "classify" ? <ClassifyPanel /> : null}

      {tab === "connections" ? (
        <ConnectionsPanel onReconcileAccount={openReconcile} />
      ) : null}

      {tab === "accounts" ? <ChartOfAccountsPanel /> : null}

      {tab === "tasks" ? <FinancesTasksPanel /> : null}
    </div>
  );
}
