import { prisma } from "@/lib/finance/prisma";
import { reviewBlocker } from "@/lib/finance/transaction-status";

export const AUTO_CLEAR_SETTLE_DAYS = 2;
export const AUTO_CLEAR_CONFIDENCE = 0.85;

export type AutoClearEligibilityInput = {
  pending: boolean;
  plaidReviewReason?: string | null;
  reconciledAt: Date | null;
  categoryId: string | null;
  categorySlug: string | null;
  groupKind?: string | null;
  uncategorizedId: string | null;
  type: string;
  plaidTxnId: string | null;
  /** Linked bill strengthens auto-clear trust. */
  billId?: string | null;
  /** Transaction posted date */
  date: Date;
  /** Evaluation time (defaults to now) */
  now?: Date;
  settleDays?: number;
};

function calendarDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** True when txn date is on or before today − settleDays (calendar). */
export function isSettledForAutoClear(
  date: Date,
  now: Date = new Date(),
  settleDays: number = AUTO_CLEAR_SETTLE_DAYS,
): boolean {
  return calendarDay(date) <= calendarDay(now) - settleDays * 86_400_000;
}

export function hasAutoClearTrustSignal(input: {
  type: string;
  categorySlug: string | null;
  plaidTxnId: string | null;
  billId?: string | null;
  date: Date;
  now?: Date;
  settleDays?: number;
}): boolean {
  if (
    input.type === "transfer" &&
    (input.categorySlug === "transfers" ||
      input.categorySlug === "credit-card-payments")
  ) {
    return true;
  }
  if ((input.plaidTxnId ?? "").startsWith("import:")) {
    return true;
  }
  if (input.billId) {
    return true;
  }
  return isSettledForAutoClear(input.date, input.now, input.settleDays);
}

/**
 * High-confidence auto-clear gate (mirrors Coach ≥ 0.85 policy).
 * Never clears inbox or pending.
 */
export function isAutoClearEligible(input: AutoClearEligibilityInput): boolean {
  if (input.reconciledAt || reviewBlocker(input)) return false;
  return hasAutoClearTrustSignal({
    type: input.type,
    categorySlug: input.categorySlug,
    plaidTxnId: input.plaidTxnId,
    billId: input.billId,
    date: input.date,
    now: input.now,
    settleDays: input.settleDays,
  });
}

/**
 * Set reconciledAt on transactions.
 * Never accept an inbox or pending row, including automated callers.
 */
export async function setTransactionsReconciled(
  ids: string[],
  reconciled: boolean,
  _opts?: { requireCategorized?: boolean },
): Promise<{ updated: number; accountIds: string[] }> {
  if (ids.length === 0) return { updated: 0, accountIds: [] };

  const uncategorized = reconciled
    ? await prisma.category.findUnique({
        where: { slug: "uncategorized" },
        select: { id: true },
      })
    : null;

  let targetIds = ids;
  if (reconciled) {
    const rows = await prisma.transaction.findMany({
      where: { id: { in: ids }, pending: false, plaidReviewReason: null },
      select: {
        id: true,
        categoryId: true,
        category: { select: { slug: true, group: { select: { kind: true } } } },
      },
    });
    const uncategorizedId = uncategorized?.id ?? null;
    targetIds = rows
      .filter(
        (r) =>
          !reviewBlocker({
            pending: false,
            categoryId: r.categoryId,
            categorySlug: r.category?.slug ?? null,
            groupKind: r.category?.group?.kind,
            uncategorizedId,
          }),
      )
      .map((r) => r.id);
    if (targetIds.length === 0) return { updated: 0, accountIds: [] };
  }

  const sample = await prisma.transaction.findMany({
    where: {
      id: { in: targetIds },
      ...(reconciled ? { pending: false, reconciledAt: null } : {}),
    },
    select: { accountId: true },
    distinct: ["accountId"],
  });

  const result = await prisma.transaction.updateMany({
    where: {
      id: { in: targetIds },
      ...(reconciled ? {
        pending: false,
        plaidReviewReason: null,
        reconciledAt: null,
        categoryId: uncategorized ? { not: uncategorized.id } : { not: null },
        category: { group: { kind: { not: "inbox" } } },
      } : {}),
    },
    data: { reconciledAt: reconciled ? new Date() : null },
  });

  return {
    updated: result.count,
    accountIds: sample.map((s) => s.accountId),
  };
}
