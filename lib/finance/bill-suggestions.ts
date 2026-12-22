import { createHash } from "node:crypto";
import { scanBillSeries } from "./bill-detect";
import { billDateLabel } from "./bill-match-dates";
import { validatePredictionEdit, type BillSuggestionAction, type BillSuggestionPayload } from "./bill-input";
import { getDb } from "@/lib/finance/db";
import { billPaymentWhere, formatReportMoney as formatMoney } from "@/lib/finance/report-policy";
import { prisma } from "@/lib/finance/prisma";

export type { BillSuggestionPayload } from "./bill-input";

type Candidate = Awaited<ReturnType<typeof scanBillSeries>>["series"][number];
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const candidateId = (s: Candidate) => `forecast-${digest(s.fingerprint)}`;
const revision = (s: Candidate) => digest([s.evidence, s.forecast]);

/** Reading Plan is side-effect free, including before the first scheduled scan. */
export async function listPendingBillSuggestions(): Promise<BillSuggestionPayload[]> {
  const { series } = await scanBillSeries();
  if (!series.length) return [];
  const categories = await prisma.category.findMany({
    where: { id: { in: series.flatMap((s) => s.forecast.categoryId ? [s.forecast.categoryId] : []) } },
    select: { id: true, name: true },
  });
  const names = new Map(categories.map((c) => [c.id, c.name]));
  return series.map((s) => {
    const { row, forecast, evidence, samples } = s;
    return {
      ...forecast,
      id: row?.id ?? candidateId(s),
      revision: revision(s),
      fingerprint: s.fingerprint,
      name: evidence.name,
      amountLabel: formatMoney(forecast.amount),
      categoryName: names.get(forecast.categoryId ?? "") ?? null,
      hitCount: evidence.hitCount,
      sampleTxnIds: samples.map((t) => t.id),
      samples: samples.map((t) => ({ id: t.id, dateLabel: billDateLabel(t.date), amountLabel: formatMoney(-t.amount) })),
      lastSeenAt: evidence.lastSeenAt.toISOString(),
      lastSeenLabel: billDateLabel(evidence.lastSeenAt),
      nextDate: forecast.nextDate.toISOString(),
      nextDateLabel: billDateLabel(forecast.nextDate),
      status: "pending",
    };
  });
}

export function resolveBillSuggestion(id: string, action: BillSuggestionAction) {
  // The API reports validation errors inside withUserDb. Keep materialization,
  // the decision and any explicit confirmation in one rollback boundary.
  return getDb().transaction(() => applyDecision(id, action));
}

async function applyDecision(id: string, action: BillSuggestionAction) {
  const { series } = await scanBillSeries();
  const s = series.find((item) => item.row?.id === id || candidateId(item) === id);
  const stale = "The suggested charges changed. Refresh and review them again.";
  if (!s || (action.revision !== undefined && revision(s) !== action.revision)) throw new Error(stale);
  const { evidence, forecast, fingerprint } = s;
  if (!s.row) {
    const created = await prisma.billSuggestion.createMany({
      data: [{ fingerprint, ...evidence }], skipDuplicates: true,
    });
    if (!created.count) throw new Error(stale);
  }
  const where = {
    fingerprint, status: "pending", overrideNextDate: s.row?.overrideNextDate ?? null,
    overrideAmount: s.row?.overrideAmount ?? null, overrideCadence: s.row?.overrideCadence ?? null,
    overrideCategoryId: s.row?.overrideCategoryId ?? null, skippedThrough: s.row?.skippedThrough ?? null,
  };
  if (action.action === "dismiss") {
    return prisma.billSuggestion.update({ where, data: { status: "dismissed" }, select: { id: true } });
  }
  if (action.action === "skip") {
    return prisma.billSuggestion.update({
      where, data: { ...evidence, skippedThrough: forecast.nextDate }, select: { id: true },
    });
  }
  if (action.action === "edit") {
    validatePredictionEdit(action.changes, new Date());
    const { amount, cadence, nextDate, categoryId } = action.changes;
    if (categoryId && categoryId !== forecast.categoryId &&
      !(await prisma.category.count({ where: { id: categoryId, isArchived: false, group: { kind: "lifestyle" } } }))) {
      throw new Error("Choose an active bill category.");
    }
    return prisma.billSuggestion.update({
      where, data: {
        ...evidence, overrideAmount: amount, overrideCadence: cadence, overrideCategoryId: categoryId,
        overrideNextDate: new Date(nextDate), skippedThrough: null,
      }, select: { id: true },
    });
  }
  if (action.action !== "accept") throw new Error("Unknown suggestion action.");
  const { createBillRecord } = await import("@/lib/finance/api-v1-ledger");
  let categoryId = forecast.categoryId;
  if (!categoryId) {
    const fallback = await prisma.category.findFirst({
      where: {
        isArchived: false,
        OR: [{ slug: "subscriptions" }, { slug: "uncategorized" }],
      },
      orderBy: { slug: "asc" },
      select: { id: true },
    });
    categoryId = fallback?.id ?? null;
  }
  if (!categoryId) throw new Error("No category available for bill");

  const claimed = await prisma.billSuggestion.update({
    where, data: { ...evidence, status: "accepted" }, select: { id: true },
  });
  const bill = await createBillRecord({
    name: evidence.name,
    categoryId,
    amount: forecast.amount,
    cadence: forecast.cadence,
    nextDate: forecast.nextDate.toISOString().slice(0, 10),
    notes: `Detected from recurring charges (${evidence.hitCount} hits)`,
  });

  const sampleIds = s.samples.map((t) => t.id);
  const linked = await prisma.transaction.updateMany({
    where: {
      ...billPaymentWhere, type: "expense", billId: null,
      account: { currency: "USD", isActive: true },
      OR: s.samples.map(({ id, amount, date, memo, accountId }) => ({ id, amount, date, memo, accountId })),
    },
    data: { billId: bill.id },
  });
  if (linked.count !== sampleIds.length) throw new Error(stale);

  await prisma.billSuggestion.update({
    where: { id: claimed.id },
    data: { billId: bill.id },
  });

  return { billId: bill.id, suggestionId: claimed.id, linkedCount: linked.count };
}

export const acceptBillSuggestion = (id: string) => resolveBillSuggestion(id, { action: "accept" });
export const dismissBillSuggestion = (id: string) => resolveBillSuggestion(id, { action: "dismiss" });
