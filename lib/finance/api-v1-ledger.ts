import { format } from "date-fns";
import { sql } from "drizzle-orm";
import {
  compareByRenewalUrgency,
  DOCUMENT_KIND_LABELS,
  DOCUMENT_STATUS_LABELS,
  isDocumentKind,
  personalDocumentStatus,
  type DocumentKind,
} from "@/lib/finance/documents";
import { getDb, getUserId } from "@/lib/finance/db";
import { reviewBlocker } from "@/lib/finance/transaction-status";
import { formatMoney } from "@/lib/finance/money";
import { formatReportMoney, reportMonth, sumMoney, validBillDate } from "@/lib/finance/report-policy";
import { validateBillFields } from "./bill-input";
import { billDateLabel } from "./bill-match-dates";
import { computeNetWorth } from "@/lib/finance/net-worth";
import { prisma } from "@/lib/finance/prisma";
import { setTransactionsReconciled } from "@/lib/finance/reconcile-clear";
import { categoryMonthActuals } from "@/lib/finance/reports";
import {
  encodeCursor,
  getRegisterFilterOptions,
  listTransactions,
  transactionRevision,
  type TransactionListFilters,
} from "@/lib/finance/transactions";
import { buildTransactionsPayload } from "@/lib/finance/api-v1";
import { buildPlaidFeedsFreshness } from "@/lib/finance/plaid-freshness";
import { seedBusinessDefaultsForEntity } from "@/lib/business/hubs";
import { resolveStatus } from "@/lib/finance/transaction-status";

async function revalidateFinanceSpendLazy(userId: string, dates?: Date[]) {
  const { revalidateFinanceSpend } = await import("@/lib/finance/spend-cache");
  revalidateFinanceSpend(userId, dates);
}

function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function parseOptionalDate(raw: string | undefined): Date | undefined {
  if (!raw?.trim()) return undefined;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return undefined;
  return d;
}

export function parseTransactionListFilters(
  searchParams: URLSearchParams,
): TransactionListFilters {
  const limit = Number(searchParams.get("limit") ?? "40");
  const year = Number(searchParams.get("year"));
  const month = Number(searchParams.get("month"));
  const period = !searchParams.has("from") && !searchParams.has("to") &&
    Number.isInteger(year) && year >= 1900 && year <= 9999 &&
    Number.isInteger(month) && month >= 1 && month <= 12 ? reportMonth(year, month) : null;
  const categoryIdsRaw = searchParams.get("categoryIds")?.trim();
  const categoryIds = categoryIdsRaw !== undefined
    ? categoryIdsRaw
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
    : undefined;
  return {
    limit: Number.isFinite(limit) ? limit : 40,
    cursor: searchParams.get("cursor") ?? undefined,
    accountId: searchParams.get("accountId") ?? undefined,
    entityId: searchParams.get("entityId") ?? undefined,
    categoryId: searchParams.get("categoryId") ?? undefined,
    categoryIds,
    tripId: searchParams.get("tripId") ?? undefined,
    type: searchParams.get("type") ?? undefined,
    q: searchParams.get("q") ?? undefined,
    inboxOnly: searchParams.get("inboxOnly") === "1" || searchParams.get("inboxOnly") === "true",
    spendOnly: ["1", "true"].includes(searchParams.get("spendOnly") ?? ""),
    from: period?.start ?? parseOptionalDate(searchParams.get("from") ?? undefined),
    to: period?.end ?? parseOptionalDate(searchParams.get("to") ?? undefined),
  };
}

/**
 * Finances drilldown filters: resolve groupId / groupName → categoryIds once,
 * then reuse listTransactions (never load the whole month client-side).
 */
export async function resolveFinancesTransactionFilters(
  searchParams: URLSearchParams,
): Promise<TransactionListFilters> {
  const base = parseTransactionListFilters(searchParams);
  const groupId = searchParams.get("groupId")?.trim() || undefined;
  const groupName = searchParams.get("groupName")?.trim() || undefined;

  if (base.categoryId || base.categoryIds) {
    return base;
  }

  if (groupId) {
    const cats = await prisma.category.findMany({
      where: { groupId },
      select: { id: true },
    });
    return { ...base, categoryIds: cats.map((c) => c.id) };
  }

  if (groupName) {
    if (groupName.toLowerCase() === "inbox") {
      return { ...base, inboxOnly: true };
    }
    const cats = await prisma.category.findMany({
      where: { group: { name: groupName } },
      select: { id: true },
    });
    return { ...base, categoryIds: cats.map((c) => c.id) };
  }

  return base;
}

export async function buildTransactionsListPayload(
  filters: TransactionListFilters,
  opts?: {
    includeFilterOptions?: boolean;
    includeFreshness?: boolean;
  },
) {
  const includeFilterOptions = opts?.includeFilterOptions ?? true;
  const includeFreshness = opts?.includeFreshness ?? true;

  const payload = await buildTransactionsPayload(filters);
  const result: Record<string, unknown> = {
    ...payload,
  };

  const [filterOptions, plaidItems] = await Promise.all([
    includeFilterOptions ? getRegisterFilterOptions() : Promise.resolve(null),
    includeFreshness
      ? prisma.plaidItem.findMany({
          select: {
            status: true,
            lastSyncedAt: true,
            lastRefreshedAt: true,
            lastSuccessfulUpdate: true,
            updatedAt: true,
          },
        })
      : Promise.resolve(null),
  ]);

  if (plaidItems) {
    result.freshness = buildPlaidFeedsFreshness(plaidItems);
  }
  if (filterOptions) {
    result.filterOptions = {
      accounts: filterOptions.accounts.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        entityId: a.entityId,
        entityName: a.entity.name,
      })),
      entities: filterOptions.entities,
      categories: filterOptions.categories.map((c) => ({
        id: c.id,
        name: c.name,
        code: c.code,
        slug: c.slug,
        groupName: c.group.name,
        groupKind: c.group.kind,
      })),
      bills: filterOptions.bills.map((b) => ({
        id: b.id,
        name: b.name,
        categoryId: b.categoryId,
      })),
    };
  }

  return result;
}

export async function buildTransactionDetailPayload(id: string) {
  const t = await prisma.transaction.findUnique({
    where: { id },
    include: {
      account: { select: { id: true, name: true, type: true, currency: true } },
      counterpartyAccount: { select: { id: true, name: true, type: true } },
      category: {
        select: {
          id: true,
          name: true,
          code: true,
          slug: true,
          group: { select: { name: true, id: true, kind: true, slug: true } },
        },
      },
      contact: { select: { id: true, name: true, kind: true } },
      merchant: { select: { id: true, name: true } },
      bill: { select: { id: true, name: true } },
      trip: { select: { id: true, name: true } },
    },
  });
  if (!t) return null;
  return {
    id: t.id,
    revision: transactionRevision(t),
    manual: !t.plaidTxnId,
    currency: t.account.currency,
    entityId: t.entityId,
    date: t.date.toISOString(),
    memo: t.memo,
    amount: t.amount,
    amountLabel: formatReportMoney(t.amount, {
      signed: true,
      currency: t.account.currency,
    }),
    plaidReviewReason: t.plaidReviewReason,
    type: t.type,
    why: t.why ?? null,
    account: t.account
      ? { id: t.account.id, name: t.account.name, type: t.account.type }
      : null,
    counterpartyAccount: t.counterpartyAccount
      ? {
          id: t.counterpartyAccount.id,
          name: t.counterpartyAccount.name,
          type: t.counterpartyAccount.type,
        }
      : null,
    category: t.category
      ? {
          id: t.category.id,
          name: t.category.name,
          code: t.category.code,
          slug: t.category.slug,
          groupName: t.category.group?.name ?? null,
          groupId: t.category.group?.id,
          groupKind: t.category.group?.kind,
          groupSlug: t.category.group?.slug,
        }
      : null,
    contact: t.contact
      ? { id: t.contact.id, name: t.contact.name, kind: t.contact.kind }
      : null,
    merchant: t.merchant
      ? { id: t.merchant.id, name: t.merchant.name }
      : null,
    billId: t.billId ?? null,
    bill: t.bill ? { id: t.bill.id, name: t.bill.name } : null,
    trip: t.trip ? { id: t.trip.id, name: t.trip.name } : null,
    transferPairId: t.transferPairId ?? null,
    pending: t.pending,
    reconciledAt: t.reconciledAt?.toISOString() ?? null,
    status: resolveStatus({
      pending: t.pending,
      reconciledAt: t.reconciledAt,
      categoryId: t.categoryId,
      categorySlug: t.category?.slug ?? null,
      groupKind: t.category?.group?.kind,
      uncategorizedId: null,
    }),
  };
}

export type CreateTransactionInput = {
  accountId: string;
  amount: number;
  type: string;
  date: string;
  memo?: string | null;
  categoryId?: string | null;
  billId?: string | null;
  tripId?: string | null;
};

export async function createManualTransaction(input: CreateTransactionInput) {
  await getDb().execute(sql`select id from finance.accounts
    where id = ${input.accountId} and user_id = ${getUserId()} for update`);
  const account = await prisma.account.findUniqueOrThrow({
    where: { id: input.accountId },
  });
  if (!account.isActive) throw new Error("Relink this archived account before adding transactions.");
  const type = input.type.trim();
  if (!["income", "expense", "refund", "distribution", "contribution", "transfer", "tax_payment"].includes(type)) {
    throw new Error("Choose a valid transaction type.");
  }

  const amount = Number(input.amount);
  if (!amount || !Number.isSafeInteger(Math.round(amount * 100)) ||
      Math.abs(Math.round(amount * 100) / 100 - amount) > 1e-9) {
    throw new Error("Enter a nonzero amount in cents or whole dollars.");
  }

  const signed =
    type === "income" || type === "refund" || type === "distribution" || type === "contribution"
      ? Math.abs(amount)
      : type === "transfer"
        ? amount
        : -Math.abs(amount);

  if (!input.date || !validBillDate(input.date)) throw new Error("Enter a valid date (YYYY-MM-DD).");
  const date = new Date(input.date);

  const txn = await prisma.transaction.create({
    data: {
      accountId: input.accountId,
      entityId: account.entityId,
      date,
      amount: signed,
      type,
      memo: input.memo?.trim() || null,
      categoryId: input.categoryId?.trim() || null,
      billId: input.billId?.trim() || null,
      tripId: input.tripId?.trim() || null,
    },
  });

  // Bank balances are independent evidence, not a counter for manual entries.
  if (account.source !== "plaid") {
    const liability = account.type === "credit" || account.type === "loan";
    await prisma.account.update({
      where: { id: input.accountId },
      data: { balance: sumMoney([account.balance, liability ? -signed : signed]), balanceAsOf: new Date() },
    });
  }

  await revalidateFinanceSpendLazy(getUserId(), [date]);

  return { id: txn.id };
}

export type PatchTransactionInput = {
  expectedRevision?: string;
  learnMerchant?: boolean;
  categoryId?: string | null;
  contactId?: string | null;
  merchantId?: string | null;
  why?: string | null;
  type?: string;
  billId?: string | null;
  tripId?: string | null;
  /** Soft transfer: other Pearl account; null clears the mark. */
  counterpartyAccountId?: string | null;
  reconcile?: boolean;
};

async function transferCategoryIdForCounterparty(
  counterpartyAccountId: string,
): Promise<string | null> {
  const counterparty = await prisma.account.findUnique({
    where: { id: counterpartyAccountId },
    select: { type: true, isActive: true },
  });
  if (!counterparty?.isActive) throw new Error("Choose an active account for this transfer.");
  const slug =
    counterparty?.type === "credit" ? "credit-card-payments" : "transfers";
  const cat = await prisma.category.findUnique({
    where: { slug },
    select: { id: true },
  });
  return cat?.id ?? null;
}

export class TransactionConflict extends Error {}

export async function patchTransaction(id: string, input: PatchTransactionInput) {
  let categoryId =
    input.categoryId === undefined ? undefined : input.categoryId?.trim() || null;
  const contactId =
    input.contactId === undefined ? undefined : input.contactId?.trim() || null;
  let merchantId =
    input.merchantId === undefined ? undefined : input.merchantId?.trim() || null;
  const why =
    input.why === undefined ? undefined : input.why?.trim() || null;
  let counterpartyAccountId =
    input.counterpartyAccountId === undefined
      ? undefined
      : input.counterpartyAccountId?.trim() || null;

  // Serialize the validation and write with bank corrections and offline replay.
  await getDb().execute(sql`select id from finance.transactions where id = ${id} and user_id = ${getUserId()} for update`);
  const existing = await prisma.transaction.findUnique({
    where: { id },
    include: { category: { select: { slug: true, group: { select: { kind: true } } } } },
  });
  if (input.expectedRevision !== undefined &&
      (!existing || transactionRevision(existing) !== input.expectedRevision)) {
    throw new TransactionConflict("This transaction changed or was removed. Reload the register and check the latest entry before trying again.");
  }
  if (!existing) throw new Error("Transaction not found");

  if (
    counterpartyAccountId &&
    counterpartyAccountId === existing.accountId
  ) {
    throw new Error("Transfer counterparty cannot be the same account");
  }

  let nextType = input.type?.trim() || undefined;

  // Soft transfer mark: setting a counterparty forces type=transfer and a
  // transfer category (unless the client already chose transfers / CC payments).
  if (counterpartyAccountId) {
    nextType = "transfer";
    const defaultCatId =
      await transferCategoryIdForCounterparty(counterpartyAccountId);
    if (categoryId) {
      const chosen = await prisma.category.findUnique({
        where: { id: categoryId },
        select: { slug: true },
      });
      if (
        chosen?.slug !== "transfers" &&
        chosen?.slug !== "credit-card-payments"
      ) {
        categoryId = defaultCatId;
      }
    } else {
      categoryId = defaultCatId;
    }
  } else if (existing.type === "transfer" && (counterpartyAccountId === null ||
      (nextType && nextType !== "transfer") || categoryId === null)) {
    // Removing a transfer must also remove the category that hides it from reports.
    if (categoryId === undefined && ["transfers", "credit-card-payments"].includes(existing.category?.slug ?? "")) {
      categoryId = null;
    }
    if (!categoryId && !nextType) nextType = existing.amount > 0 ? "income" : "expense";
  }

  const effectiveCategory = categoryId === undefined ? existing.category :
    categoryId ? await prisma.category.findUnique({
      where: { id: categoryId }, select: { slug: true, group: { select: { kind: true } } },
    }) : null;
  if (categoryId && !effectiveCategory) throw new Error("Category not found");
  const blocker = reviewBlocker({
    pending: existing.pending,
    plaidReviewReason: existing.plaidReviewReason,
    categoryId: categoryId === undefined ? existing.categoryId : categoryId,
    categorySlug: effectiveCategory?.slug ?? null,
    groupKind: effectiveCategory?.group?.kind,
    uncategorizedId: null,
  });
  if (input.reconcile === true && blocker) throw new Error(blocker);

  if ((existing.counterpartyAccountId || existing.transferPairId) && !counterpartyAccountId && ((nextType && nextType !== "transfer") ||
      (categoryId !== undefined && !["transfers", "credit-card-payments"].includes(effectiveCategory?.slug ?? "")))) {
    counterpartyAccountId = null;
  }
  if (existing.transferPairId && counterpartyAccountId !== undefined &&
      (counterpartyAccountId === null || counterpartyAccountId !== existing.counterpartyAccountId)) {
    const { clearTransferPair } = await import("@/lib/finance/transfer-pair");
    await clearTransferPair({ transactionId: id });
  }

  // Chart placement wins when the client did not set type explicitly.
  if (categoryId && nextType === undefined) {
    const { txnTypeForCategoryId } = await import(
      "@/lib/finance/txn-type-for-category"
    );
    const coerced = await txnTypeForCategoryId(categoryId);
    if (coerced) nextType = coerced;
  }

  // A normal edit (including offline replay) must not change future imports.
  if (input.learnMerchant === true) {
    if (!categoryId || merchantId === null || nextType === "transfer" ||
        effectiveCategory?.slug === "uncategorized" || effectiveCategory?.group?.kind === "inbox") {
      throw new Error("Choose a non-transfer category and a merchant to set a default.");
    }
    const { learnMerchantFromTxn } = await import(
      "@/lib/finance/api-v1-classify"
    );
    const learned = await learnMerchantFromTxn({
      memo: existing.memo,
      categoryId,
      merchantId: merchantId ?? existing.merchantId,
      forceDefaults: true,
    });
    if (!learned) throw new Error("Choose a merchant to set a default category.");
    merchantId = learned;
  }

  const updated = await prisma.transaction.update({
    where: { id },
    data: {
      ...(nextType ? { type: nextType } : {}),
      ...(input.billId !== undefined ? { billId: input.billId?.trim() || null } : {}),
      ...(input.tripId !== undefined ? { tripId: input.tripId?.trim() || null } : {}),
      ...(categoryId !== undefined ? { categoryId } : {}),
      ...(contactId !== undefined ? { contactId } : {}),
      ...(merchantId !== undefined ? { merchantId } : {}),
      ...(why !== undefined ? { why } : {}),
      ...(counterpartyAccountId !== undefined
        ? { counterpartyAccountId }
        : {}),
      ...(input.reconcile === true
        ? { reconciledAt: existing.reconciledAt ?? new Date() }
        : input.reconcile === false || blocker
          ? { reconciledAt: null }
          : {}),
    },
    select: { id: true, accountId: true, date: true, memo: true, categoryId: true },
  });

  if (input.learnMerchant === true && categoryId) {
    const { fingerprintMemo } = await import("@/lib/finance/merchant-categorize");
    const fp = fingerprintMemo(updated.memo);
    if (fp && fp !== "unknown") await prisma.agentCategoryMemory.upsert({
      where: { fingerprint: fp },
      create: {
        fingerprint: fp,
        categoryId,
        hitCount: 1,
        lastConfidence: 1,
        sampleMemo: updated.memo,
      },
      update: {
        categoryId,
        hitCount: { increment: 1 },
        lastConfidence: 1,
        sampleMemo: updated.memo,
      },
    });
  }

  // Bill links change paid totals even when the category stays the same.
  if (
    categoryId !== undefined ||
    input.billId !== undefined ||
    Boolean(nextType) ||
    counterpartyAccountId !== undefined
  ) {
    await revalidateFinanceSpendLazy(getUserId(), [updated.date]);
  }

  if (counterpartyAccountId) {
    const { pairTransactionWithCounterparty } = await import(
      "@/lib/finance/transfer-pair"
    );
    await pairTransactionWithCounterparty({
      transactionId: id,
      counterpartyAccountId,
    });
  }

  return updated;
}

export async function buildUnclearedTransactionsPayload(accountId: string, cursor?: string | null) {
  const [iso, id] = cursor?.split("|") ?? [];
  const date = iso ? new Date(iso) : null;
  if (cursor && (!id || !date || !Number.isFinite(date.getTime()))) {
    throw new Error("Invalid review cursor");
  }
  const where = { accountId, reconciledAt: null, pending: false };
  const rows = cursor ? null : await listTransactions({
    accountId,
    limit: 20,
  });
  const [page, total, bankRules] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        ...where,
        ...(date && id ? { OR: [{ date: { lt: date } }, { date, id: { lt: id } }] } : {}),
      },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take: 101,
      include: {
        account: { select: { id: true, name: true, type: true, currency: true } },
        counterpartyAccount: { select: { id: true, name: true, type: true } },
        category: { select: { id: true, name: true, slug: true, group: { select: { kind: true } } } },
        contact: { select: { id: true, name: true, kind: true } },
        merchant: { select: { id: true, name: true } },
        bill: { select: { id: true, name: true } },
      },
    }),
    prisma.transaction.count({ where }),
    prisma.bankRule.findMany({
      where: { enabled: true },
      orderBy: [{ sortOrder: "asc" }],
      select: {
        id: true,
        name: true,
        matchType: true,
        pattern: true,
        merchantId: true,
        contactId: true,
        categoryId: true,
        why: true,
        enabled: true,
        sortOrder: true,
      },
    }),
  ]);

  const { findMatchingBankRule } = await import("@/lib/finance/classify-match");
  const { fingerprintMemo } = await import("@/lib/finance/merchant-categorize");
  const uncleared = page.slice(0, 100);

  return {
    accountId,
    total,
    nextCursor: page.length > 100 ? encodeCursor(uncleared[99]!) : null,
    items: uncleared.map((t) => {
      const rule = findMatchingBankRule(t.memo, bankRules);
      return {
        id: t.id,
        revision: transactionRevision(t),
        manual: !t.plaidTxnId,
        entityId: t.entityId,
        currency: t.account.currency,
        account: { id: t.account.id, name: t.account.name, type: t.account.type },
        counterpartyAccount: t.counterpartyAccount,
        transferPairId: t.transferPairId ?? null,
        pending: t.pending,
        reconciledAt: t.reconciledAt?.toISOString() ?? null,
        status: resolveStatus({
          pending: t.pending,
          reconciledAt: t.reconciledAt,
          categoryId: t.categoryId,
          categorySlug: t.category?.slug ?? null,
          groupKind: t.category?.group?.kind,
          uncategorizedId: null,
        }),
        date: t.date.toISOString(),
        memo: t.memo,
        plaidReviewReason: t.plaidReviewReason,
        amount: t.amount,
        amountLabel: formatReportMoney(t.amount, { signed: true, currency: t.account.currency }),
        type: t.type,
        why: t.why ?? null,
        merchantKey: fingerprintMemo(t.memo),
        category: t.category
          ? { id: t.category.id, name: t.category.name, slug: t.category.slug, groupKind: t.category.group?.kind }
          : null,
        contact: t.contact
          ? { id: t.contact.id, name: t.contact.name, kind: t.contact.kind }
          : null,
        merchant: t.merchant
          ? { id: t.merchant.id, name: t.merchant.name }
          : null,
        billId: t.billId ?? null,
        bill: t.bill ? { id: t.bill.id, name: t.bill.name } : null,
        ruleMatch: rule
          ? { id: rule.id, name: rule.name, sortOrder: rule.sortOrder }
          : null,
      };
    }),
    recent: (rows?.items ?? []).map((t) => ({
      id: t.id,
      date: t.date.toISOString(),
      memo: t.memo,
      amountLabel: formatReportMoney(t.amount, { signed: true, currency: t.account.currency }),
    })),
  };
}

export async function reconcileAccountTransactions(
  accountId: string,
  transactionIds: string[],
  reconciled: boolean,
) {
  await getDb().execute(sql`select id from finance.transactions
    where user_id = ${getUserId()} and account_id = ${accountId}
      and id in (select jsonb_array_elements_text(${JSON.stringify(transactionIds)}::jsonb))
    order by id for update`);
  const owned = await prisma.transaction.findMany({
    where: { id: { in: transactionIds }, accountId },
    select: {
      id: true, pending: true, categoryId: true, reconciledAt: true, plaidReviewReason: true,
      category: { select: { slug: true, group: { select: { kind: true } } } },
    },
  });
  const byId = new Map(owned.map(t => [t.id, t]));
  const reasons: Record<string, number> = {};
  const skippedRows: { id: string; reason: string }[] = [];
  const ids: string[] = [];
  for (const id of new Set(transactionIds)) {
    const t = byId.get(id);
    let reason: string | null = null;
    if (!t) reason = "Not in this account";
    else if (reconciled) {
      reason = t.reconciledAt ? "Already reviewed" : reviewBlocker({
        ...t, categorySlug: t.category?.slug ?? null, groupKind: t.category?.group?.kind, uncategorizedId: null,
      });
    }
    if (reason) {
      reasons[reason] = (reasons[reason] ?? 0) + 1;
      skippedRows.push({ id, reason });
    } else ids.push(id);
  }
  const result = await setTransactionsReconciled(ids, reconciled, {
    requireCategorized: reconciled,
  });
  const skipped = new Set(transactionIds).size - result.updated;
  return { accountId, ...result, skipped, reasons, skippedRows };
}

export async function buildCategoriesPayload() {
  const { year, month } = (() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  })();

  // Empty books (new / sandbox users) get the lifestyle defaults so classify
  // and the CoA panel have something to work with.
  const { ensureDefaultChartOfAccounts } = await import(
    "@/lib/finance/default-chart"
  );
  await ensureDefaultChartOfAccounts();

  const [groups, monthActuals, groupOptions] = await Promise.all([
    prisma.categoryGroup.findMany({
      where: { kind: { in: ["lifestyle", "cash_only"] } },
      orderBy: { sortOrder: "asc" },
      include: {
        categories: {
          where: { isArchived: false },
          orderBy: { sortOrder: "asc" },
        },
      },
    }),
    categoryMonthActuals(year, month),
    prisma.categoryGroup.findMany({
      where: { kind: { in: ["lifestyle", "cash_only"] } },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, kind: true, slug: true },
    }),
  ]);

  // categoryMonthActuals already returns Map<categoryId, amount>
  const actualByCategory = monthActuals;

  return {
    period: { year, month },
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      kind: g.kind,
      slug: g.slug,
      categories: g.categories.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        code: c.code,
        sortOrder: c.sortOrder,
        monthActual: actualByCategory.get(c.id) ?? 0,
        monthActualLabel: formatReportMoney(actualByCategory.get(c.id) ?? 0),
      })),
    })),
    groupOptions,
  };
}

export type CreateCategoryInput = {
  name: string;
  groupId: string;
  slug?: string;
};

export async function createCategoryRecord(input: CreateCategoryInput) {
  const name = input.name.trim();
  const groupId = input.groupId.trim();
  if (!name || !groupId) throw new Error("name and groupId are required");
  const slug = input.slug?.trim() || slugify(name);

  const category = await prisma.category.create({
    data: { name, slug, groupId, sortOrder: 99 },
    select: { id: true },
  });
  return category;
}

export type PatchCategoryInput = {
  name?: string;
  isArchived?: boolean;
};

export async function patchCategoryRecord(id: string, input: PatchCategoryInput) {
  const data: { name?: string; isArchived?: boolean } = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new Error("name cannot be empty");
    data.name = name;
  }
  if (input.isArchived !== undefined) data.isArchived = input.isArchived;

  await prisma.category.update({ where: { id }, data });
  await revalidateFinanceSpendLazy(getUserId());
  return { id };
}

export type CreateCategoryGroupInput = {
  name: string;
  kind?: "lifestyle" | "cash_only";
  slug?: string;
  code?: string | null;
};

export async function createCategoryGroupRecord(input: CreateCategoryGroupInput) {
  const name = input.name.trim();
  if (!name) throw new Error("name is required");
  const kind = input.kind === "cash_only" ? "cash_only" : "lifestyle";
  const slug = input.slug?.trim() || slugify(name);

  const maxSort = await prisma.categoryGroup.findFirst({
    where: { kind: { in: ["lifestyle", "cash_only"] } },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });

  const group = await prisma.categoryGroup.create({
    data: {
      name,
      slug,
      kind,
      code: input.code?.trim() || null,
      sortOrder: (maxSort?.sortOrder ?? 0) + 10,
    },
    select: { id: true },
  });
  return group;
}

export type PatchCategoryGroupInput = {
  name?: string;
  code?: string | null;
};

export async function patchCategoryGroupRecord(
  id: string,
  input: PatchCategoryGroupInput,
) {
  const data: { name?: string; code?: string | null } = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new Error("name cannot be empty");
    data.name = name;
  }
  if (input.code !== undefined) {
    data.code = input.code?.trim() || null;
  }
  if (Object.keys(data).length === 0) {
    throw new Error("Nothing to update");
  }
  await prisma.categoryGroup.update({ where: { id }, data });
  await revalidateFinanceSpendLazy(getUserId());
  return { id };
}

export async function buildEntitiesPayload() {
  const [{ snapshots, youId }, entities] = await Promise.all([
    computeNetWorth(),
    prisma.entity.findMany({
      orderBy: { name: "asc" },
      include: {
        heldStakes: {
          where: { validTo: null },
          include: { ownerEntity: { select: { name: true } } },
        },
      },
    }),
  ]);

  const snapshotById = new Map(snapshots.map((s) => [s.id, s]));

  return {
    youId,
    entities: entities.map((e) => {
      const snap = snapshotById.get(e.id);
      return {
        id: e.id,
        name: e.name,
        slug: e.slug,
        taxClass: e.taxClass,
        notes: e.notes,
        equity: snap?.equity ?? null,
        equityLabel: snap ? formatMoney(snap.equity) : null,
        lookThroughEquity: snap?.lookThroughEquity ?? null,
        lookThroughEquityLabel: snap ? formatMoney(snap.lookThroughEquity) : null,
        owners: e.heldStakes.map((s) => ({
          ownerEntityId: s.ownerEntityId,
          ownerName: s.ownerEntity.name,
          percent: s.percent,
        })),
      };
    }),
  };
}

export type CreateEntityInput = {
  name: string;
  taxClass: string;
  slug?: string;
  notes?: string | null;
  ownerId?: string | null;
  percent?: number;
};

export async function createEntityRecord(input: CreateEntityInput) {
  const name = input.name.trim();
  if (!name) throw new Error("name is required");
  const taxClass = input.taxClass.trim();
  if (!taxClass) throw new Error("taxClass is required");

  const slug = input.slug?.trim() || slugify(name);
  const percent = input.percent ?? 100;

  const entity = await prisma.entity.create({
    data: {
      name,
      slug,
      taxClass,
      notes: input.notes?.trim() || null,
    },
    select: { id: true },
  });

  const ownerId = input.ownerId?.trim();
  if (ownerId) {
    await prisma.stake.create({
      data: {
        ownerEntityId: ownerId,
        ownedEntityId: entity.id,
        percent,
      },
    });
  }

  await seedBusinessDefaultsForEntity(entity.id, null);

  return entity;
}

export type PatchEntityInput = {
  name?: string;
  taxClass?: string;
  slug?: string;
  notes?: string | null;
};

export async function patchEntityRecord(id: string, input: PatchEntityInput) {
  const data: {
    name?: string;
    taxClass?: string;
    slug?: string;
    notes?: string | null;
  } = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new Error("name cannot be empty");
    data.name = name;
  }
  if (input.taxClass !== undefined) {
    const taxClass = input.taxClass.trim();
    if (!taxClass) throw new Error("taxClass cannot be empty");
    data.taxClass = taxClass;
  }
  if (input.slug !== undefined) data.slug = input.slug.trim() || slugify(data.name ?? "");
  if (input.notes !== undefined) data.notes = input.notes?.trim() || null;

  await prisma.entity.update({ where: { id }, data });
  return { id };
}

export async function buildBillsPayload(includeInactive = false) {
  const [bills, categories] = await Promise.all([
    prisma.bill.findMany({
      where: includeInactive ? {} : { isActive: true },
      include: { category: { include: { group: true } } },
      orderBy: [{ nextDate: "asc" }, { name: "asc" }],
    }),
    prisma.category.findMany({
      where: { isArchived: false, group: { kind: "lifestyle" } },
      include: { group: true },
      orderBy: [{ group: { sortOrder: "asc" } }, { sortOrder: "asc" }],
    }),
  ]);

  return {
    bills: bills.map((b) => ({
      id: b.id,
      name: b.name,
      amount: b.amount,
      amountLabel: formatReportMoney(b.amount),
      cadence: b.cadence,
      notes: b.notes,
      nextDate: b.nextDate?.toISOString() ?? null,
      nextDateLabel: b.nextDate ? billDateLabel(b.nextDate) : null,
      isActive: b.isActive,
      category: {
        id: b.category.id,
        name: b.category.name,
        groupName: b.category.group.name,
      },
    })),
    categoryOptions: categories.map((c) => ({
      id: c.id,
      label: `${c.group.name} · ${c.name}`,
    })),
  };
}

export type CreateBillInput = {
  name: string;
  categoryId: string;
  amount: number;
  cadence?: string;
  notes?: string | null;
  nextDate?: string | null;
};

export async function createBillRecord(input: CreateBillInput) {
  validateBillFields(input);
  const name = input.name.trim();
  const categoryId = input.categoryId.trim();
  if (!name || !categoryId) throw new Error("name and categoryId are required");

  const amount = input.amount;
  if (!amount) throw new Error("amount is required");
  if (!await prisma.category.count({ where: { id: categoryId, isArchived: false } })) {
    throw new Error("Choose an active bill category.");
  }

  const bill = await prisma.bill.create({
    data: {
      name,
      categoryId,
      amount,
      cadence: input.cadence?.trim() || "monthly",
      notes: input.notes?.trim() || null,
      nextDate: input.nextDate ? new Date(input.nextDate) : null,
    },
    select: { id: true },
  });
  await revalidateFinanceSpendLazy(getUserId());
  return bill;
}

export type PatchBillInput = {
  name?: string;
  categoryId?: string;
  amount?: number;
  cadence?: string;
  notes?: string | null;
  nextDate?: string | null;
  isActive?: boolean;
};

export async function patchBillRecord(id: string, input: PatchBillInput) {
  validateBillFields(input);
  if (input.categoryId && !await prisma.category.count({ where: { id: input.categoryId.trim(), isArchived: false } })) {
    throw new Error("Choose an active bill category.");
  }
  if (input.isActive !== undefined && typeof input.isActive !== "boolean") throw new Error("Invalid bill status.");
  const data: {
    name?: string;
    categoryId?: string;
    amount?: number;
    cadence?: string;
    notes?: string | null;
    nextDate?: Date | null;
    isActive?: boolean;
  } = {};

  if (input.name !== undefined) data.name = input.name.trim();
  if (input.categoryId !== undefined) data.categoryId = input.categoryId.trim();
  if (input.amount !== undefined) data.amount = Number(input.amount);
  if (input.cadence !== undefined) data.cadence = input.cadence.trim() || "monthly";
  if (input.notes !== undefined) data.notes = input.notes?.trim() || null;
  if (input.nextDate !== undefined) {
    data.nextDate = input.nextDate ? new Date(input.nextDate) : null;
  }
  if (input.isActive !== undefined) data.isActive = input.isActive;

  await prisma.bill.update({ where: { id }, data });
  await revalidateFinanceSpendLazy(getUserId());
  return { id };
}

export async function buildPersonalDocumentsPayload() {
  const now = new Date();
  const rawDocs = await prisma.personalDocument.findMany({
    orderBy: [{ renewsOn: "asc" }, { name: "asc" }],
  });

  const withStatus = rawDocs.map((d) => ({
    ...d,
    status: personalDocumentStatus(d.kind, d.renewsOn, now),
  }));
  withStatus.sort(compareByRenewalUrgency);

  const documents = withStatus.map((d) => {
    const kind = isDocumentKind(d.kind) ? d.kind : ("other" as DocumentKind);
    return {
      id: d.id,
      name: d.name,
      kind: d.kind,
      kindLabel: DOCUMENT_KIND_LABELS[kind],
      holder: d.holder,
      issuer: d.issuer,
      identifier: d.identifier,
      issuedOn: d.issuedOn?.toISOString() ?? null,
      renewsOn: d.renewsOn?.toISOString() ?? null,
      renewsOnLabel: d.renewsOn ? format(d.renewsOn, "MMM d, yyyy") : null,
      notes: d.notes,
      status: d.status,
      statusLabel: DOCUMENT_STATUS_LABELS[d.status],
    };
  });

  const counts = {
    overdue: documents.filter((d) => d.status === "overdue").length,
    dueSoon: documents.filter((d) => d.status === "due_soon").length,
    current: documents.filter((d) => d.status === "current").length,
    noDate: documents.filter((d) => d.status === "no_date").length,
  };

  return { documents, counts };
}

export type CreatePersonalDocumentInput = {
  name: string;
  kind?: string;
  holder?: string | null;
  issuer?: string | null;
  identifier?: string | null;
  issuedOn?: string | null;
  renewsOn?: string | null;
  notes?: string | null;
};

function dateOnlyFromIso(raw: string | null | undefined): Date | null {
  if (!raw?.trim()) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return new Date(y, mo - 1, d, 12, 0, 0, 0);
  }
  const dt = new Date(raw);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export async function createPersonalDocumentRecord(input: CreatePersonalDocumentInput) {
  const name = input.name.trim();
  if (!name) throw new Error("name is required");
  const kindRaw = input.kind?.trim() || "other";
  const kind = isDocumentKind(kindRaw) ? kindRaw : "other";

  const doc = await prisma.personalDocument.create({
    data: {
      name,
      kind,
      holder: input.holder?.trim() || null,
      issuer: input.issuer?.trim() || null,
      identifier: input.identifier?.trim() || null,
      issuedOn: dateOnlyFromIso(input.issuedOn),
      renewsOn: dateOnlyFromIso(input.renewsOn),
      notes: input.notes?.trim() || null,
    },
    select: { id: true },
  });
  return doc;
}

export type PatchPersonalDocumentInput = Partial<CreatePersonalDocumentInput>;

export async function patchPersonalDocumentRecord(
  id: string,
  input: PatchPersonalDocumentInput,
) {
  const data: {
    name?: string;
    kind?: string;
    holder?: string | null;
    issuer?: string | null;
    identifier?: string | null;
    issuedOn?: Date | null;
    renewsOn?: Date | null;
    notes?: string | null;
  } = {};

  if (input.name !== undefined) data.name = input.name.trim();
  if (input.kind !== undefined) {
    const kindRaw = input.kind.trim() || "other";
    data.kind = isDocumentKind(kindRaw) ? kindRaw : "other";
  }
  if (input.holder !== undefined) data.holder = input.holder?.trim() || null;
  if (input.issuer !== undefined) data.issuer = input.issuer?.trim() || null;
  if (input.identifier !== undefined) data.identifier = input.identifier?.trim() || null;
  if (input.issuedOn !== undefined) data.issuedOn = dateOnlyFromIso(input.issuedOn);
  if (input.renewsOn !== undefined) data.renewsOn = dateOnlyFromIso(input.renewsOn);
  if (input.notes !== undefined) data.notes = input.notes?.trim() || null;

  await prisma.personalDocument.update({ where: { id }, data });
  return { id };
}