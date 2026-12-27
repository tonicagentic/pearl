import {
  detectBillClustersFromTxns,
  parseSampleIds,
  strongestPerMerchant,
  type DetectedBillCluster,
  type BillDetectTxn,
} from "@/lib/finance/bill-detect-core";
import { prisma } from "@/lib/finance/prisma";
import { billPaymentWhere } from "@/lib/finance/report-policy";
import { coveredByBill, matchSeries, resolveForecast } from "./bill-forecast";
import { fingerprintMemo } from "./merchant-categorize";

export {
  detectBillClustersFromTxns,
  parseSampleIds,
  type DetectedBillCluster,
  type BillDetectTxn,
};

const LOOKBACK_MONTHS = 37; // Three annual charges, including the next due month.

/** Read current evidence on demand; Plan does not depend on a coach job having run. */
export async function scanBillSeries(opts?: { lookbackMonths?: number; now?: Date }) {
  const lookback = opts?.lookbackMonths ?? LOOKBACK_MONTHS;
  const now = opts?.now ?? new Date();
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - lookback, 1));

  const [txns, bills, existingSuggestions] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        ...billPaymentWhere,
        type: "expense",
        account: { currency: "USD", isActive: true },
        date: { gte: since, lte: now },
      },
      select: {
        id: true,
        accountId: true,
        date: true,
        amount: true,
        memo: true,
        categoryId: true,
        billId: true,
        category: { select: { slug: true, group: { select: { slug: true } } } },
      },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take: 5000,
    }),
    prisma.bill.findMany({
      where: { isActive: true },
      select: { id: true, name: true, nextDate: true, amount: true, cadence: true, categoryId: true },
    }),
    prisma.billSuggestion.findMany({
      where: { status: { in: ["pending", "accepted", "dismissed"] } },
    }),
  ]);

  const payments = new Map<string, BillDetectTxn[]>();
  for (const txn of txns) {
    const merchant = fingerprintMemo(txn.memo);
    const matches = payments.get(merchant) ?? [];
    matches.push(txn);
    payments.set(merchant, matches);
  }
  const byId = new Map(txns.map((t) => [t.id, t]));
  const clusters = detectBillClustersFromTxns(txns.map(({ category, ...txn }) => ({
    ...txn, categorySlug: category === null ? null : category?.slug, groupSlug: category?.group?.slug,
  })));
  const series = strongestPerMerchant(clusters).flatMap((cluster) => {
    const row = matchSeries(cluster, existingSuggestions);
    if (row && row.status !== "pending") return [];
    const forecast = resolveForecast(cluster, row ?? {
      overrideAmount: null, overrideCadence: null, overrideNextDate: null,
      overrideCategoryId: null, skippedThrough: null,
    }, now);
    const charges = payments.get(cluster.merchant) ?? [];
    if (!forecast || coveredByBill(cluster, bills, charges) ||
      (row && coveredByBill({ ...cluster, ...forecast }, bills, charges))) return [];
    const { name, amount, cadence, categoryId, hitCount, lastSeenAt, nextDate } = cluster;
    const evidence = {
      name, amount, cadence, categoryId, hitCount, lastSeenAt, nextDate,
      sampleTxnIds: JSON.stringify(cluster.sampleTxnIds),
    };
    return [{
      row, forecast, evidence, fingerprint: row?.fingerprint ?? cluster.fingerprint,
      samples: cluster.sampleTxnIds.map((id) => byId.get(id)!),
    }];
  });
  return { checked: txns.length, series };
}

/** Persist only detection fields. Never overwrite a decision on a concurrent scan. */
export async function runBillDetectPass(opts?: { lookbackMonths?: number }) {
  const { checked, series } = await scanBillSeries(opts);
  const fresh = series.filter((s) => !s.row);
  let suggestedCount = 0;
  if (fresh.length) {
    suggestedCount = (await prisma.billSuggestion.createMany({
      data: fresh.map(({ fingerprint, evidence }) => ({ fingerprint, ...evidence })),
      skipDuplicates: true,
    })).count;
  }
  for (const { row, evidence } of series) {
    if (!row) continue;
    suggestedCount += (await prisma.billSuggestion.updateMany({
      where: { id: row.id, status: "pending" }, data: evidence,
    })).count;
  }
  return { checked, suggestedCount, clusterCount: series.length };
}
