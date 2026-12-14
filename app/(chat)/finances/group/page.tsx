import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import {
  FinancesCard,
  FinancesLoading,
} from "@/components/finances/finances-shell";
import { currentYearMonth } from "@/lib/finance/money";
import { formatReportMoney } from "@/lib/finance/report-policy";
import { financesCategoryHref } from "@/lib/finance/report-period";
import { getMonthSpendSummaryCached } from "@/lib/finance/spend-cache";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Group",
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

export default function FinancesGroupPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<FinancesLoading label="Loading group…" />}>
      <ResolvedGroup searchParams={searchParams} />
    </Suspense>
  );
}

async function ResolvedGroup({
  searchParams,
}: {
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

  const sp = await searchParams;
  const { year, month } = parseYearMonth(sp);
  const groupId = firstParam(sp.groupId) ?? null;
  const groupNameParam = firstParam(sp.groupName) ?? null;

  const accountId = firstParam(sp.accountId) || undefined;
  const entityId = firstParam(sp.entityId) || undefined;
  const summary = await getMonthSpendSummaryCached(viewer.id, year, month, accountId, entityId);
  const back = new URLSearchParams({ year: String(year), month: String(month) });
  if (accountId) back.set("spendAccountId", accountId);
  if (entityId) back.set("entityId", entityId);
  const group = groupId
    ? summary.groups.find((g) => g.groupId === groupId) ?? null
    : groupNameParam
      ? summary.groups.find((g) => g.name === groupNameParam) ?? null
      : null;

  const categories = summary.categories
    .filter((c) => {
      if (!c.amount) return false;
      if (groupId) return c.groupId === groupId;
      if (groupNameParam) return c.groupName === groupNameParam;
      return false;
    })
    .sort((a, b) => b.amount - a.amount);

  const title = group?.name ?? groupNameParam ?? "Group";

  return (
    <>
      <div className="flex flex-col gap-1">
        <Link
          href={`/finances?${back}`}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← Spend
        </Link>
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">
          {monthLabel(year, month)}
        </p>
        {group ? (
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {formatReportMoney(group.amount)}
          </p>
        ) : null}
      </div>

      {categories.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No categories in this group for the month.
        </p>
      ) : (
        <ul className="overflow-hidden rounded-xl border bg-card">
          {categories.map((cat, index) => (
            <li key={cat.categoryId ?? `uncat:${cat.name}`}>
              {index > 0 ? <div className="mx-4 h-px bg-border" /> : null}
              <Link
                href={financesCategoryHref({
                  categoryId: cat.categoryId,
                  accountId,
                  entityId,
                  year,
                  month,
                })}
                className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40"
              >
                <span className="truncate text-sm font-medium">{cat.name}</span>
                <span className="text-sm font-medium tabular-nums">
                  {formatReportMoney(cat.amount)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
