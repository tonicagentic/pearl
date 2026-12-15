import { createHash } from "node:crypto";
import { inboxWhere, postedRunningBalances, spendWhere } from "./report-policy";
import { prisma, type ModelRow, type WhereInput } from "./prisma";
import {
  resolveStatus,
  type RegisterStatus,
} from "./transaction-status";

export {
  normalizeRegisterStatus,
  isInboxCategory,
  resolveStatus,
  type RegisterStatus,
} from "./transaction-status";

export type TransactionListFilters = {
  accountId?: string;
  entityId?: string;
  categoryId?: string;
  /** Prefer over loading the whole month when drilling from a group. */
  categoryIds?: string[];
  tripId?: string;
  inboxOnly?: boolean;
  /** Explicit Spend drilldown only; normal registers must retain pending rows. */
  spendOnly?: boolean;
  q?: string;
  from?: Date;
  to?: Date;
  type?: string;
  cursor?: string; // `${isoDate}|${id}` of last row
  limit?: number;
};

export type TransactionListItem = ModelRow<"transaction"> & {
  account: Pick<ModelRow<"account">, "id" | "name" | "type" | "currency">;
  counterpartyAccount: Pick<
    ModelRow<"account">,
    "id" | "name" | "type"
  > | null;
  category:
    | (Pick<ModelRow<"category">, "id" | "name" | "code" | "slug"> & {
        group: Pick<ModelRow<"categoryGroup">, "id" | "name" | "kind" | "slug" | "code">;
      })
    | null;
  contact: Pick<ModelRow<"contact">, "id" | "name" | "kind"> | null;
  merchant: Pick<ModelRow<"merchant">, "id" | "name"> | null;
  trip: Pick<ModelRow<"trip">, "id" | "name"> | null;
  bill: Pick<ModelRow<"bill">, "id" | "name"> | null;
  /** Running balance after this txn when `accountId` filter is set; else 0. */
  balanceAfter: number;
};

/** Chronological running balance per txn for one account (tip = statement balance). */
async function computeAccountRunningBalances(
  accountId: string,
): Promise<Map<string, number>> {
  const [account, rows] = await Promise.all([
    prisma.account.findUnique({
      where: { id: accountId },
      select: { balance: true, type: true },
    }),
    prisma.transaction.findMany({
      where: { accountId },
      select: { id: true, amount: true, pending: true },
      orderBy: [{ date: "desc" }, { id: "desc" }],
    }),
  ]);
  return account ? postedRunningBalances(account, rows) : new Map();
}

function decodeCursor(cursor?: string): { date: Date; id: string } | null {
  if (!cursor) return null;
  const [iso, id] = cursor.split("|");
  if (!iso || !id) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return { date, id };
}

export function encodeCursor(row: { date: Date; id: string }) {
  return `${row.date.toISOString()}|${row.id}`;
}

export async function listTransactions(filters: TransactionListFilters = {}) {
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 100);
  const cursor = decodeCursor(filters.cursor);

  const where: WhereInput = {};

  if (filters.accountId) where.accountId = filters.accountId;
  if (filters.entityId) where.entityId = filters.entityId;
  if (filters.categoryIds) {
    where.categoryId = { in: filters.categoryIds };
  } else if (filters.categoryId) {
    where.categoryId = filters.categoryId;
  }
  if (filters.tripId) where.tripId = filters.tripId;
  if (filters.type) where.type = filters.type;
  if (filters.q?.trim()) {
    where.memo = { contains: filters.q.trim() };
  }
  if (filters.from || filters.to) {
    where.date = {};
    if (filters.from) where.date.gte = filters.from;
    if (filters.to) where.date.lt = filters.to;
  }
  const conditions: WhereInput[] = [];
  if (filters.spendOnly) conditions.push(spendWhere(filters.inboxOnly));
  else if (filters.inboxOnly) conditions.push(inboxWhere);

  if (cursor) {
    conditions.push({
      OR: [
        { date: { lt: cursor.date } },
        { date: cursor.date, id: { lt: cursor.id } },
      ],
    });
  }
  if (conditions.length) where.AND = conditions;

  const rows = await prisma.transaction.findMany({
    where,
    orderBy: [{ date: "desc" }, { id: "desc" }],
    take: limit + 1,
    include: {
      account: { select: { id: true, name: true, type: true, currency: true } },
      counterpartyAccount: { select: { id: true, name: true, type: true } },
      category: {
        select: {
          id: true,
          name: true,
          code: true,
          slug: true,
          group: { select: { id: true, name: true, slug: true, kind: true, code: true } },
        },
      },
      contact: { select: { id: true, name: true, kind: true } },
      merchant: { select: { id: true, name: true } },
      trip: { select: { id: true, name: true } },
      bill: { select: { id: true, name: true } },
    },
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor =
    hasMore && page.length > 0
      ? encodeCursor(page[page.length - 1]!)
      : null;

  const balanceAfterById = filters.accountId
    ? await computeAccountRunningBalances(filters.accountId)
    : null;

  const items: TransactionListItem[] = page.map((row) => ({
    ...row,
    balanceAfter: balanceAfterById?.get(row.id) ?? 0,
  }));

  return { items, nextCursor, hasMore };
}

// Include bank corrections and review state even when the writer didn't
// advance updated_at. Do not send Plaid transaction identifiers to mobile.
export function transactionRevision(t: ModelRow<"transaction">) {
  return createHash("sha256").update(JSON.stringify([
    t.id, t.updatedAt, t.accountId, t.entityId, t.date, t.amount, t.memo, t.type,
    t.categoryId, t.contactId, t.merchantId, t.why, t.billId, t.tripId, t.transferPairId,
    t.counterpartyAccountId, t.plaidTxnId, t.plaidReviewReason, t.pending, t.reconciledAt,
  ])).digest("hex");
}

export async function countInbox() {
  return prisma.transaction.count({ where: inboxWhere });
}

export async function getRegisterFilterOptions() {
  const [accounts, entities, categories, bills] = await Promise.all([
    prisma.account.findMany({
      select: { id: true, name: true, type: true, isActive: true, currency: true, entityId: true, entity: { select: { name: true } } },
      orderBy: [{ entity: { name: "asc" } }, { name: "asc" }],
    }),
    prisma.entity.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.category.findMany({
      where: { isArchived: false },
      select: {
        id: true,
        name: true,
        code: true,
        slug: true,
        group: { select: { name: true, kind: true, sortOrder: true } },
      },
      orderBy: [{ group: { sortOrder: "asc" } }, { sortOrder: "asc" }],
    }),
    prisma.bill.findMany({
      where: { isActive: true },
      select: { id: true, name: true, categoryId: true },
      orderBy: [{ name: "asc" }],
    }),
  ]);
  return { accounts, entities, categories, bills };
}

export type RegisterLedgerRow = {
  id: string;
  date: string;
  amount: number;
  type: string;
  memo: string | null;
  pending: boolean;
  reconciledAt: string | null;
  plaidTxnId: string | null;
  categoryId: string | null;
  billId: string | null;
  tripId: string | null;
  accountId: string;
  entityId: string;
  accountName: string;
  accountType: string;
  currency: string;
  categoryName: string | null;
  categorySlug: string | null;
  tripName: string | null;
  balanceAfter: number;
  source: "Imported" | "Manual";
  status: RegisterStatus;
};

/** Full ledger for the client register, with per-account running balances. */
export async function listLedgerForRegister(): Promise<{
  rows: RegisterLedgerRow[];
  oversized: boolean;
}> {
  const [uncategorized, rows] = await Promise.all([
    prisma.category.findUnique({
      where: { slug: "uncategorized" },
      select: { id: true },
    }),
    prisma.transaction.findMany({
      orderBy: [{ date: "desc" }, { id: "desc" }],
      include: {
        account: { select: { id: true, name: true, type: true, currency: true, balance: true } },
        category: { select: { id: true, name: true, slug: true } },
        trip: { select: { id: true, name: true } },
      },
    }),
  ]);

  const uncategorizedId = uncategorized?.id ?? null;
  const byAccount = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byAccount.get(row.accountId) ?? [];
    list.push(row);
    byAccount.set(row.accountId, list);
  }

  const balanceAfterById = new Map<string, number>();
  for (const accountRows of byAccount.values()) {
    for (const [id, balance] of postedRunningBalances(accountRows[0]!.account, accountRows)) {
      balanceAfterById.set(id, balance);
    }
  }

  const mapped: RegisterLedgerRow[] = rows.map((r) => ({
    id: r.id,
    date: r.date.toISOString(),
    amount: r.amount,
    type: r.type,
    memo: r.memo,
    pending: r.pending,
    reconciledAt: r.reconciledAt?.toISOString() ?? null,
    plaidTxnId: r.plaidTxnId,
    categoryId: r.categoryId,
    billId: r.billId,
    tripId: r.tripId,
    accountId: r.accountId,
    entityId: r.entityId,
    accountName: r.account.name,
    accountType: r.account.type,
    currency: r.account.currency,
    categoryName: r.category?.name ?? null,
    categorySlug: r.category?.slug ?? null,
    tripName: r.trip?.name ?? null,
    balanceAfter: balanceAfterById.get(r.id) ?? 0,
    source: r.plaidTxnId ? "Imported" : "Manual",
    status: resolveStatus({
      pending: r.pending,
      categoryId: r.categoryId,
      categorySlug: r.category?.slug ?? null,
      reconciledAt: r.reconciledAt,
      uncategorizedId,
    }),
  }));

  return { rows: mapped, oversized: mapped.length > 5000 };
}
