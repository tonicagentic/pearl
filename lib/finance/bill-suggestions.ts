import { format } from "date-fns";

import { parseSampleIds } from "@/lib/finance/bill-detect-core";
import { createBillRecord } from "@/lib/finance/api-v1-ledger";
import { formatMoney } from "@/lib/finance/money";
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
    take: 40,
  });
  return rows.map(toPayload);
}

/** Accept a suggestion: create bill, link sample txns, mark accepted. */
export async function acceptBillSuggestion(id: string) {
  const row = await prisma.billSuggestion.findUnique({
    where: { id },
    include: { category: true },
  });
  if (!row) throw new Error("Suggestion not found");
  if (row.status !== "pending") throw new Error("Suggestion is not pending");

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

  const bill = await createBillRecord({
    name: row.name,
    categoryId,
    amount: row.amount,
    cadence: row.cadence,
    nextDate: row.nextDate?.toISOString() ?? null,
    notes: `Detected from recurring charges (${row.hitCount} hits)`,
  });

  const sampleIds = parseSampleIds(row.sampleTxnIds);
  if (sampleIds.length > 0) {
    await prisma.transaction.updateMany({
      where: { id: { in: sampleIds }, billId: null },
      data: { billId: bill.id },
    });
  }

  await prisma.billSuggestion.update({
    where: { id },
    data: { status: "accepted", billId: bill.id },
  });

  return { billId: bill.id, suggestionId: id, linkedCount: sampleIds.length };
}

export async function dismissBillSuggestion(id: string) {
  const row = await prisma.billSuggestion.findUnique({ where: { id } });
  if (!row) throw new Error("Suggestion not found");
  await prisma.billSuggestion.update({
    where: { id },
    data: { status: "dismissed" },
  });
  return { id };
}
