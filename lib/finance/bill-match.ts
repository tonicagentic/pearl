import { advanceBillNextDate } from "@/lib/finance/bill-match-dates";
import { fingerprintMemo } from "@/lib/finance/merchant-categorize";
import { prisma } from "@/lib/finance/prisma";

export { advanceBillNextDate } from "@/lib/finance/bill-match-dates";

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

type BillRow = {
  id: string;
  categoryId: string;
  amount: number;
  cadence: string;
  nextDate: Date | null;
  fingerprints: Set<string>;
};

/**
 * Match categorized expenses to active bills by category + amount + date,
 * preferring merchant fingerprint affinity from prior linked transactions.
 */
export async function runBillMatchPass(opts?: { limit?: number }) {
  const limit = opts?.limit ?? 500;
  const uncategorized = await prisma.category.findUnique({
    where: { slug: "uncategorized" },
    select: { id: true },
  });
  const uncategorizedId = uncategorized?.id ?? null;

  const [rawBills, candidates, linkedHistory] = await Promise.all([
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
        memo: true,
      },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take: limit,
    }),
    prisma.transaction.findMany({
      where: {
        billId: { not: null },
        pending: false,
        type: { in: ["expense", "tax_payment"] },
      },
      select: { billId: true, memo: true },
      orderBy: [{ date: "desc" }],
      take: 2000,
    }),
  ]);

  if (rawBills.length === 0 || candidates.length === 0) {
    return { checked: candidates.length, matchedCount: 0, matches: [] as Array<{ transactionId: string; billId: string }> };
  }

  const fpsByBill = new Map<string, Set<string>>();
  for (const row of linkedHistory) {
    if (!row.billId) continue;
    const fp = fingerprintMemo(row.memo);
    if (!fp) continue;
    const set = fpsByBill.get(row.billId) ?? new Set<string>();
    set.add(fp);
    fpsByBill.set(row.billId, set);
  }

  const bills: BillRow[] = rawBills.map((b) => ({
    ...b,
    fingerprints: fpsByBill.get(b.id) ?? new Set(),
  }));

  const billsByCategory = new Map<string, BillRow[]>();
  for (const bill of bills) {
    const list = billsByCategory.get(bill.categoryId) ?? [];
    list.push(bill);
    billsByCategory.set(bill.categoryId, list);
  }

  const usedBillIds = new Set<string>();
  const matches: Array<{ transactionId: string; billId: string }> = [];
  let matchedCount = 0;

  for (const txn of candidates) {
    if (!txn.categoryId) continue;
    const pool = (billsByCategory.get(txn.categoryId) ?? []).filter(
      (b) =>
        !usedBillIds.has(b.id) &&
        amountsClose(txn.amount, b.amount) &&
        dateMatches(txn.date, b.nextDate),
    );
    if (pool.length === 0) continue;

    const txnFp = fingerprintMemo(txn.memo);
    const affinity = pool.filter(
      (b) => txnFp && b.fingerprints.has(txnFp),
    );
    const match = (affinity[0] ?? pool[0])!;

    usedBillIds.add(match.id);
    await prisma.transaction.update({
      where: { id: txn.id },
      data: { billId: match.id },
    });

    if (match.nextDate && match.cadence !== "one_time") {
      const advanced = advanceBillNextDate(match.nextDate, match.cadence);
      match.nextDate = advanced;
      await prisma.bill.update({
        where: { id: match.id },
        data: { nextDate: advanced },
      });
    }

    matchedCount += 1;
    matches.push({ transactionId: txn.id, billId: match.id });
  }

  return { checked: candidates.length, matchedCount, matches };
}
