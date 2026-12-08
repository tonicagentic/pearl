import {
  detectBillClustersFromTxns,
  parseSampleIds,
  type DetectedBillCluster,
  type BillDetectTxn,
} from "@/lib/finance/bill-detect-core";
import { prisma } from "@/lib/finance/prisma";

export {
  detectBillClustersFromTxns,
  parseSampleIds,
  type DetectedBillCluster,
  type BillDetectTxn,
};

const LOOKBACK_MONTHS = 12;

/** Scan recent expenses and upsert pending bill suggestions. */
export async function runBillDetectPass(opts?: { lookbackMonths?: number }) {
  const lookback = opts?.lookbackMonths ?? LOOKBACK_MONTHS;
  const since = new Date();
  since.setMonth(since.getMonth() - lookback);

  const [txns, bills, existingSuggestions] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        pending: false,
        type: { in: ["expense", "tax_payment"] },
        date: { gte: since },
      },
      select: {
        id: true,
        date: true,
        amount: true,
        memo: true,
        categoryId: true,
        billId: true,
      },
      orderBy: [{ date: "desc" }],
      take: 5000,
    }),
    prisma.bill.findMany({
      where: { isActive: true },
      select: { amount: true, cadence: true, categoryId: true },
    }),
    prisma.billSuggestion.findMany({
      where: { status: { in: ["pending", "accepted", "dismissed"] } },
      select: { fingerprint: true, status: true },
    }),
  ]);

  const existingBillKeys = new Set<string>();
  for (const b of bills) {
    const amt = Number(b.amount).toFixed(2);
    existingBillKeys.add(`${b.categoryId}:${amt}:${b.cadence}`);
    existingBillKeys.add(`*:${amt}:${b.cadence}`);
  }

  const dismissed = new Set(
    existingSuggestions
      .filter((s) => s.status === "dismissed" || s.status === "accepted")
      .map((s) => s.fingerprint),
  );

  const clusters = detectBillClustersFromTxns(txns, { existingBillKeys }).filter(
    (c) => !dismissed.has(c.fingerprint),
  );

  let upserted = 0;
  for (const c of clusters) {
    const sampleTxnIds = JSON.stringify(c.sampleTxnIds);
    const existing = await prisma.billSuggestion.findFirst({
      where: { fingerprint: c.fingerprint },
    });
    if (existing) {
      if (existing.status !== "pending") continue;
      await prisma.billSuggestion.update({
        where: { id: existing.id },
        data: {
          name: c.name,
          amount: c.amount,
          cadence: c.cadence,
          categoryId: c.categoryId,
          sampleTxnIds,
          hitCount: c.hitCount,
          lastSeenAt: c.lastSeenAt,
          nextDate: c.nextDate,
        },
      });
    } else {
      await prisma.billSuggestion.create({
        data: {
          fingerprint: c.fingerprint,
          name: c.name,
          amount: c.amount,
          cadence: c.cadence,
          categoryId: c.categoryId,
          sampleTxnIds,
          hitCount: c.hitCount,
          lastSeenAt: c.lastSeenAt,
          nextDate: c.nextDate,
          status: "pending",
        },
      });
    }
    upserted += 1;
  }

  return {
    checked: txns.length,
    suggestedCount: upserted,
    clusterCount: clusters.length,
  };
}
