import { format } from "date-fns";

import { parseSampleIds } from "@/lib/finance/bill-detect-core";
import { getDb } from "@/lib/finance/db";
import { billPaymentWhere, formatReportMoney as formatMoney } from "@/lib/finance/report-policy";
import { prisma } from "@/lib/finance/prisma";

export type BillSuggestionPayload = {
  id: string;
  fingerprint: string;
  name: string;
  amount: number;
  amountLabel: string;
  cadence: string;
  categoryId: string | null;
  categoryName: string | null;
  hitCount: number;
  sampleTxnIds: string[];
  lastSeenAt: string | null;
  lastSeenLabel: string | null;
  nextDate: string | null;
  nextDateLabel: string | null;
  status: string;
};

function toPayload(row: {
  id: string;
  fingerprint: string;
  name: string;
  amount: number;
  cadence: string;
  categoryId: string | null;
  hitCount: number;
  sampleTxnIds: string;
  lastSeenAt: Date | null;
  nextDate: Date | null;
  status: string;
  category?: { name: string } | null;
}): BillSuggestionPayload {
  const sampleTxnIds = parseSampleIds(row.sampleTxnIds);
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    name: row.name,
    amount: row.amount,
    amountLabel: formatMoney(row.amount),
    cadence: row.cadence,
    categoryId: row.categoryId,
    categoryName: row.category?.name ?? null,
    hitCount: row.hitCount,
    sampleTxnIds,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    lastSeenLabel: row.lastSeenAt
      ? format(row.lastSeenAt, "MMM d, yyyy")
      : null,
    nextDate: row.nextDate?.toISOString() ?? null,
    nextDateLabel: row.nextDate ? format(row.nextDate, "MMM d, yyyy") : null,
    status: row.status,
  };
}

export async function listPendingBillSuggestions() {
  const rows = await prisma.billSuggestion.findMany({
    where: { status: "pending" },
    include: { category: true },
    orderBy: [{ hitCount: "desc" }, { lastSeenAt: "desc" }],
  });
  const suggestions = rows.map(toPayload);
  const ids = suggestions.flatMap((s) => s.sampleTxnIds);
  if (!ids.length) return [];
  const eligible = await prisma.transaction.findMany({
    where: { ...billPaymentWhere, billId: null, id: { in: ids } },
    select: { id: true },
  });
  const eligibleIds = new Set(eligible.map((t) => t.id));
  return suggestions.filter((s) =>
    s.amount > 0 && s.sampleTxnIds.length > 0 && s.sampleTxnIds.every((id) => eligibleIds.has(id)),
  ).slice(0, 40);
}

/** Accept a suggestion: create bill, link sample txns, mark accepted. */
export async function acceptBillSuggestion(id: string) {
  // The API catches errors inside withUserDb. Roll back the entire acceptance
  // to a savepoint before that catch can commit a partially linked bill.
  return getDb().transaction(() => acceptPendingSuggestion(id));
}

async function acceptPendingSuggestion(id: string) {
  const { createBillRecord } = await import("@/lib/finance/api-v1-ledger");
  const row = await prisma.billSuggestion.findUnique({
    where: { id },
    include: { category: true },
  });
  if (!row) throw new Error("Suggestion not found");
  if (row.status !== "pending") throw new Error("Suggestion is not pending");
  const sampleIds = [...new Set(parseSampleIds(row.sampleTxnIds))];
  const eligible = { ...billPaymentWhere, id: { in: sampleIds }, billId: null };
  if (
    !(row.amount > 0) || !sampleIds.length ||
    (await prisma.transaction.count({ where: eligible })) !== sampleIds.length
  ) {
    throw new Error("The suggested charges changed. Refresh and review them again.");
  }

  let categoryId = row.categoryId;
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

  const claimed = await prisma.billSuggestion.updateMany({
    where: { id, status: "pending" },
    data: { status: "accepted" },
  });
  if (!claimed.count) throw new Error("Suggestion is not pending");
  const bill = await createBillRecord({
    name: row.name,
    categoryId,
    amount: row.amount,
    cadence: row.cadence,
    nextDate: row.nextDate?.toISOString() ?? null,
    notes: `Detected from recurring charges (${row.hitCount} hits)`,
  });

  const linked = await prisma.transaction.updateMany({
    where: eligible,
    data: { billId: bill.id },
  });
  if (linked.count !== sampleIds.length) throw new Error("The suggested charges changed.");

  await prisma.billSuggestion.update({
    where: { id },
    data: { billId: bill.id },
  });

  return { billId: bill.id, suggestionId: id, linkedCount: linked.count };
}

export async function dismissBillSuggestion(id: string) {
  const row = await prisma.billSuggestion.findUnique({ where: { id } });
  if (!row) throw new Error("Suggestion not found");
  await prisma.billSuggestion.update({
    where: { id, status: "pending" },
    data: { status: "dismissed" },
  });
  return { id };
}
