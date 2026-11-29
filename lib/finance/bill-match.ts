import { prisma } from "@/lib/finance/prisma";

const AMOUNT_TOLERANCE = 0.05;
const DATE_WINDOW_DAYS = 7;

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function daysBetween(a: Date, b: Date) {
  return Math.abs(
    Math.round(
      (startOfDay(a).getTime() - startOfDay(b).getTime()) /
        (1000 * 60 * 60 * 24),
    ),
  );
}

function amountsClose(txnAmount: number, billAmount: number) {
  const paid = Math.abs(txnAmount);
  if (paid < 0.0001 || billAmount < 0.0001) return false;
  const delta = Math.abs(paid - billAmount);
  return delta <= Math.max(0.01, billAmount * AMOUNT_TOLERANCE);
}

function dateMatches(txnDate: Date, nextDate: Date | null) {
  if (!nextDate) {
    const now = new Date();
    return (
      txnDate.getFullYear() === now.getFullYear() &&
      txnDate.getMonth() === now.getMonth()
    );
  }
  return daysBetween(txnDate, nextDate) <= DATE_WINDOW_DAYS;
}

export function advanceBillNextDate(
  from: Date,
  cadence: string,
): Date {
  const next = new Date(from);
  switch (cadence) {
    case "weekly":
      next.setDate(next.getDate() + 7);
      break;
    case "semi_annual":
      next.setMonth(next.getMonth() + 6);
      break;
    case "annual":
      next.setFullYear(next.getFullYear() + 1);
      break;
    case "one_time":
      break;
    case "monthly":
    default:
      next.setMonth(next.getMonth() + 1);
      break;
  }
  return next;
}

/**
 * Match categorized uncleared expenses to active bills by category + amount +
 * date window, then set billId (and advance nextDate when present).
 */
export async function runBillMatchPass(opts?: { limit?: number }) {
  const limit = opts?.limit ?? 500;
  const uncategorized = await prisma.category.findUnique({
    where: { slug: "uncategorized" },
    select: { id: true },
  });
  const uncategorizedId = uncategorized?.id ?? null;

  const [bills, candidates] = await Promise.all([
    prisma.bill.findMany({
      where: { isActive: true },
      select: {
        id: true,
        categoryId: true,
        amount: true,
        cadence: true,
        nextDate: true,
      },
    }),
    prisma.transaction.findMany({
      where: {
        pending: false,
        billId: null,
        type: { in: ["expense", "tax_payment"] },
        categoryId: { not: null },
        ...(uncategorizedId
          ? { NOT: { categoryId: uncategorizedId } }
          : {}),
      },
      select: {
        id: true,
        date: true,
        amount: true,
        categoryId: true,
      },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take: limit,
    }),
  ]);

  if (bills.length === 0 || candidates.length === 0) {
    return { checked: candidates.length, matchedCount: 0 };
  }

  const billsByCategory = new Map<string, typeof bills>();
  for (const bill of bills) {
    const list = billsByCategory.get(bill.categoryId) ?? [];
    list.push(bill);
    billsByCategory.set(bill.categoryId, list);
  }

  const usedBillIds = new Set<string>();
  let matchedCount = 0;

  for (const txn of candidates) {
    if (!txn.categoryId) continue;
    const pool = billsByCategory.get(txn.categoryId) ?? [];
    const match = pool.find(
      (b) =>
        !usedBillIds.has(b.id) &&
        amountsClose(txn.amount, b.amount) &&
        dateMatches(txn.date, b.nextDate),
    );
    if (!match) continue;

    usedBillIds.add(match.id);
    await prisma.transaction.update({
      where: { id: txn.id },
      data: { billId: match.id },
    });

    if (match.nextDate && match.cadence !== "one_time") {
      await prisma.bill.update({
        where: { id: match.id },
        data: {
          nextDate: advanceBillNextDate(match.nextDate, match.cadence),
        },
      });
    }

    matchedCount += 1;
  }

  return { checked: candidates.length, matchedCount };
}
