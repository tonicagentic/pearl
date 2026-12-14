import { fingerprintMemo } from "@/lib/finance/merchant-categorize";
import { prisma } from "@/lib/finance/prisma";
import { billPaymentWhere, cents } from "@/lib/finance/report-policy";

/** Preserve the due day where possible and clamp to the last day of short months. */
export function advanceBillNextDate(from: Date, cadence: string) {
  const next = new Date(from);
  if (cadence === "one_time") return next;
  if (cadence === "weekly") {
    next.setUTCDate(next.getUTCDate() + 7);
    return next;
  }
  const months = cadence === "annual" ? 12 : cadence === "semi_annual" ? 6 : cadence === "quarterly" ? 3 : 1;
  next.setUTCMonth(next.getUTCMonth() + months + 1, 0);
  next.setUTCDate(Math.min(from.getUTCDate(), next.getUTCDate()));
  return next;
}

const AMOUNT_TOLERANCE = 0.05;
const DATE_WINDOW_DAYS = 7;

function startOfDay(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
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
  const paid = -cents(txnAmount);
  const expected = cents(billAmount);
  if (paid <= 0 || expected <= 0) return false;
  return Math.abs(paid - expected) <= Math.max(1, expected * AMOUNT_TOLERANCE);
}

function dateMatches(txnDate: Date, nextDate: Date | null) {
  if (!nextDate) return false;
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
        ...billPaymentWhere,
        account: { currency: "USD", isActive: true },
        reconciledAt: null,
        billId: null,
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
        ...billPaymentWhere,
        billId: { not: null },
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
    const compatible = txnFp
      ? pool.filter((b) => b.fingerprints.size === 0 || b.fingerprints.has(txnFp))
      : pool.filter((b) => b.fingerprints.size === 0);
    const matchesByMerchant = affinity.length ? affinity : compatible;
    if (matchesByMerchant.length !== 1) continue;
    const match = matchesByMerchant[0]!;

    const linked = await prisma.transaction.updateMany({
      where: {
        ...billPaymentWhere,
        account: { currency: "USD", isActive: true },
        id: txn.id,
        billId: null,
        categoryId: txn.categoryId,
        reconciledAt: null,
        amount: txn.amount,
        date: txn.date,
      },
      data: { billId: match.id },
    });
    if (!linked.count) continue;
    usedBillIds.add(match.id);

    if (match.nextDate) {
      const advanced = match.cadence === "one_time" ? null : advanceBillNextDate(match.nextDate, match.cadence);
      await prisma.bill.update({
        where: { id: match.id, nextDate: match.nextDate, isActive: true },
        data: { nextDate: advanced },
      });
    }

    matchedCount += 1;
    matches.push({ transactionId: txn.id, billId: match.id });
  }

  return { checked: candidates.length, matchedCount, matches };
}
