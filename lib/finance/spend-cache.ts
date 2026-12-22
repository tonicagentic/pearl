import { cacheLife, cacheTag, revalidateTag } from "next/cache";

import { getMonthSpendSummary } from "@/lib/finance/spend-summary";
import type { MonthSpendSummary } from "@/lib/finance/spend-summary";

export function financeSpendUserTag(userId: string) {
  return `finance-spend:${userId}`;
}

export function financeSpendMonthTag(
  userId: string,
  year: number,
  month: number,
) {
  return `finance-spend:${userId}:${year}-${String(month).padStart(2, "0")}`;
}

export function financeSpendAccountTag(
  userId: string,
  year: number,
  month: number,
  accountId: string | null | undefined,
) {
  const scope = accountId?.trim() || "all";
  return `${financeSpendMonthTag(userId, year, month)}:${scope}`;
}

function yearMonthKey(d: Date) {
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/**
 * Cached lean month spend for Finances Sankey.
 * Next includes both scope arguments in the cache key. All variants share
 * the user/month tags so a ledger change invalidates every affected view.
 */
export async function getMonthSpendSummaryCached(
  userId: string,
  year: number,
  month: number,
  accountId?: string | null,
  entityId?: string | null,
): Promise<MonthSpendSummary> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag(financeSpendUserTag(userId));
  cacheTag(financeSpendMonthTag(userId, year, month));
  cacheTag(financeSpendAccountTag(userId, year, month, accountId));
  return getMonthSpendSummary({ userId, year, month, accountId, entityId });
}

/**
 * Invalidate Finances spend caches when ledger amounts/categories change.
 * Pass txn dates when known to also bust specific month tags.
 */
export function revalidateFinanceSpend(userId: string, dates?: Date[]) {
  if (!userId) return;
  // Route handlers must not serve the stale month on the first post-write read.
  revalidateTag(financeSpendUserTag(userId), { expire: 0 });
  if (!dates?.length) return;
  const seen = new Set<string>();
  for (const d of dates) {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) continue;
    const { year, month } = yearMonthKey(d);
    const key = `${year}-${month}`;
    if (seen.has(key)) continue;
    seen.add(key);
    revalidateTag(financeSpendMonthTag(userId, year, month), { expire: 0 });
  }
}
