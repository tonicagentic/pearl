import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import {
  FinancesCard,
  FinancesLoading,
} from "@/components/finances/finances-shell";
import { TransactionsRegister } from "@/components/finances/transactions-register";
import { formatReportMoney } from "@/lib/finance/report-policy";
import { FINANCES_UNCATEGORIZED_ID } from "@/lib/finance/report-period";
import { getMonthSpendSummaryCached } from "@/lib/finance/spend-cache";
import { currentYearMonth } from "@/lib/finance/money";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Category",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseYearMonth(sp: Record<string, string | string[] | undefined>) {
  const now = currentYearMonth();
  const yearRaw = Number(firstParam(sp.year));
  const monthRaw = Number(firstParam(sp.month));
  const year =
    Number.isFinite(yearRaw) && yearRaw >= 2000 && yearRaw <= 2100
      ? Math.trunc(yearRaw)
      : now.year;
  const month =
    Number.isFinite(monthRaw) && monthRaw >= 1 && monthRaw <= 12
      ? Math.trunc(monthRaw)
      : now.month;
  return { year, month };
}

function monthLabel(year: number, month: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(new Date(year, month - 1, 1));
}

export default function FinancesCategoryPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>;
  readonly searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<FinancesLoading label="Loading category…" />}>
      <ResolvedCategory params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ResolvedCategory({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>;
  readonly searchParams: SearchParams;
}) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus);

  if (!viewer || setupStatus.storageMode !== "database") {
    return (
      <FinancesCard message="Sign in with durable storage configured to see finances." />
    );
  }

  if (!process.env.FINANCE_DATABASE_URL) {
    return (
      <FinancesCard message="Finance database is not configured for this environment." />
    );
  }

  const { id } = await params;
  const sp = await searchParams;
  const { year, month } = parseYearMonth(sp);
  const isUncategorized = id === FINANCES_UNCATEGORIZED_ID;

  const accountId = firstParam(sp.accountId) || undefined;
  const entityId = firstParam(sp.entityId) || undefined;
  const summary = await getMonthSpendSummaryCached(viewer.id, year, month, accountId, entityId);
  const back = new URLSearchParams({ year: String(year), month: String(month) });
  if (accountId) back.set("spendAccountId", accountId);
  if (entityId) back.set("entityId", entityId);
  const category = isUncategorized
    ? {
        categoryId: null,
        groupId: null,
        name: "Uncategorized",
        groupName: "Inbox",
        amount: summary.inboxSpent,
      }
    : summary.categories.find((c) => c.categoryId === id) ?? null;

  const name = category?.name ?? (isUncategorized ? "Uncategorized" : "Category");
  const amount = category?.amount ?? 0;
  const share = isUncategorized ? "Needs review" :
    summary.totalSpent > 0 ? `${Math.round((amount / summary.totalSpent) * 100)}% of spend` : "";

  // Ensure TransactionsRegister sees the right filters on this URL.
  const from = summary.from.slice(0, 10);
  const to = summary.to.slice(0, 10);
  const needed = new URLSearchParams();
  needed.set("year", String(year));
  needed.set("month", String(month));
  needed.set("from", from);
  needed.set("to", to);
  if (accountId) needed.set("accountId", accountId);
  if (entityId) needed.set("entityId", entityId);
  if (isUncategorized) {
    needed.set("inboxOnly", "1");
  } else {
    needed.set("categoryId", id);
  }
  const hasCategory =
    firstParam(sp.categoryId) === id ||
    (isUncategorized && firstParam(sp.inboxOnly) === "1");
  const hasBounds =
    firstParam(sp.from) === from && firstParam(sp.to) === to;
  if (!hasCategory || !hasBounds) {
    redirect(`/finances/categories/${encodeURIComponent(id)}?${needed}`);
  }

  return (
    <>
      <div className="flex flex-col gap-1">
        <Link
          href={`/finances?${back}`}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← Spend
        </Link>
        {category?.groupName ? (
          <p className="text-xs text-muted-foreground">{category.groupName}</p>
        ) : null}
        <h1 className="text-lg font-semibold">{name}</h1>
        <p className="text-sm text-muted-foreground">
          {monthLabel(year, month)}
        </p>
        <div className="mt-1 flex items-baseline justify-between gap-3">
          <p className="text-2xl font-semibold tabular-nums">
            {formatReportMoney(amount)}
          </p>
          <p className="text-sm text-muted-foreground">{share}</p>
        </div>
      </div>

      <Suspense fallback={<FinancesLoading label="Loading transactions…" />}>
        <TransactionsRegister
          filters={{
            year: String(year),
            month: String(month),
            from,
            to,
            accountId,
            entityId,
            spendOnly: true,
            ...(isUncategorized
              ? { inboxOnly: true }
              : { categoryId: id }),
          }}
        />
      </Suspense>
    </>
  );
}
