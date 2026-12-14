import Link from "next/link";

import {
  financesCategoryHref,
  financesGroupHref } from "@/lib/finance/report-period";
import { formatReportMoney as formatMoney } from "@/lib/finance/report-policy";
import type { MonthSpendSummary } from "@/lib/finance/spend-summary";

/** Grouped category rows under the Spend Sankey. */
export function SpendCategoryList({
  summary, accountId, entityId,
}: {
  readonly summary: MonthSpendSummary;
  readonly accountId?: string;
  readonly entityId?: string;
}) {
  const groups = summary.groups
    .slice()
    .sort((a, b) => b.amount - a.amount);

  if (groups.length === 0) {
    return (
 <p className="py-4 text-center text-sm text-muted-foreground">
        No spending this month.
      </p>
    );
  }

  return (
 <section className="flex flex-col gap-4">
 <h2 className="text-sm font-medium text-muted-foreground">
        Categories
      </h2>
      {groups.map((group) => {
        const cats = summary.categories
          .filter((c) => {
            if (group.groupId) return c.groupId === group.groupId;
            return c.groupName === group.name && c.groupId == null;
          })
          .sort((a, b) => b.amount - a.amount);

        return (
 <div key={group.groupId ?? `name:${group.name}`} className="flex flex-col gap-2">
            <Link
              href={financesGroupHref({
                accountId, entityId,
                year: summary.year,
                month: summary.month,
                groupId: group.groupId,
                groupName: group.groupId ? undefined : group.name })}
 className="flex items-baseline justify-between gap-3 px-1 hover:opacity-80"
            >
 <span className="text-sm font-medium">{group.name}</span>
 <span className="text-xs text-muted-foreground tabular-nums">
                {formatMoney(group.amount)}
              </span>
            </Link>
 <ul className="overflow-hidden rounded-xl border bg-card">
              {cats.map((cat, index) => (
                <li key={cat.categoryId ?? `uncat:${cat.name}`}>
 {index > 0 ? <div className="mx-4 h-px bg-border" /> : null}
                  <Link
                    href={financesCategoryHref({
                      accountId, entityId,
                      categoryId: cat.categoryId,
                      year: summary.year,
                      month: summary.month })}
 className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40"
                  >
 <span className="truncate text-sm font-medium">
                      {cat.name}
                    </span>
 <span className="text-sm font-medium tabular-nums">
                      {formatMoney(cat.amount)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
