import { sql } from "drizzle-orm";
import { getDb, getUserId, serial } from "./db";
import { prisma } from "./prisma";
import { isInboxCategory } from "./transaction-status";
import { PLAID_SYNC_STALE_MS } from "./plaid-freshness";
import { sumMoney } from "./report-policy";

export type AccountRegisterRow = {
  id: string;
  name: string;
  type: string;
  source: string;
  sourceLabel: "Manual" | "Plaid";
  currency: string;
  /** Bank/statement balance (Plaid current or manual override). */
  balance: number;
  balanceAsOf: string;
  balanceWarning: string | null;
  entityId: string;
  entityName: string;
  /** Uncleared lines (reconciledAt null, excluding pending). */
  unclearedCount: number;
  inboxCount: number;
  unclearedSum: number;
  needsReconcile: boolean;
  plaidItemId: string | null;
  institutionName: string | null;
  plaidItemStatus: string | null;
  plaidItemUpdatedAt: string | null;
};

export type BankFeedItem = {
  id: string;
  institutionName: string;
  status: string;
  accountCount: number;
  reviewCount: number;
  newAccountsAvailable: boolean;
  updatedAt: string;
  lastSyncedAt: string | null;
  lastRefreshedAt: string | null;
  lastSuccessfulUpdate: string | null;
};

export async function listPlaidFeeds(): Promise<BankFeedItem[]> {
  const items = await prisma.plaidItem.findMany({
    where: { status: { not: "archived" } },
    include: { _count: { select: { accounts: true } } },
    orderBy: { createdAt: "desc" },
  });
  if (!items.length) return [];
  const counts = await serial(() => getDb().execute<{ id: string; count: number; available: boolean }>(sql`
    SELECT p.id, p.new_accounts_available AS available, count(r.account_id)::int AS count
    FROM finance.plaid_items p
    LEFT JOIN finance.accounts a ON a.plaid_item_id = p.id AND a.user_id = p.user_id
    LEFT JOIN (
      SELECT account_id FROM finance.transactions
        WHERE user_id = ${getUserId()} AND plaid_review_reason IS NOT NULL
      UNION ALL
      SELECT account_id FROM finance.plaid_import_conflicts WHERE user_id = ${getUserId()}
    ) r ON r.account_id = a.id
    WHERE p.user_id = ${getUserId()} GROUP BY p.id
  `));
  const details = new Map(counts.rows.map((r) => [r.id, r]));
  return items.map((p) => ({
    id: p.id,
    institutionName: p.institutionName ?? "Bank",
    status: p.status,
    accountCount: p._count.accounts,
    reviewCount: details.get(p.id)?.count ?? 0,
    newAccountsAvailable: details.get(p.id)?.available ?? false,
    updatedAt: p.updatedAt.toISOString(),
    lastSyncedAt: p.lastSyncedAt?.toISOString() ?? null,
    lastRefreshedAt: p.lastRefreshedAt?.toISOString() ?? null,
    lastSuccessfulUpdate: p.lastSuccessfulUpdate?.toISOString() ?? null,
  }));
}

function sourceLabel(source: string): AccountRegisterRow["sourceLabel"] {
  if (source === "plaid") return "Plaid";
  return "Manual";
}

export async function listAccountsForRegister(): Promise<{
  rows: AccountRegisterRow[];
  entities: { id: string; name: string }[];
  feeds: BankFeedItem[];
}> {
  const [accounts, totals, feeds] = await Promise.all([
    prisma.account.findMany({
      where: { isActive: true },
      include: {
        entity: { select: { id: true, name: true } },
        plaidItem: {
          select: {
            id: true,
            institutionName: true,
            status: true,
            updatedAt: true,
            lastSuccessfulUpdate: true,
          },
        },
      },
      orderBy: [{ entity: { name: "asc" } }, { name: "asc" }],
    }),
    serial(() => getDb().execute<{ accountId: string; count: number; inbox: number; sum: string }>(sql`
      SELECT t.account_id AS "accountId", count(*)::int AS count,
        count(*) FILTER (WHERE t.category_id IS NULL OR c.slug = 'uncategorized' OR g.kind = 'inbox')::int AS inbox,
        sum(t.amount) AS sum
      FROM finance.transactions t
      JOIN finance.accounts a ON a.id = t.account_id AND a.user_id = t.user_id AND a.is_active
      LEFT JOIN finance.categories c ON c.id = t.category_id AND c.user_id = t.user_id
      LEFT JOIN finance.category_groups g ON g.id = c.group_id AND g.user_id = t.user_id
      WHERE t.user_id = ${getUserId()} AND t.reconciled_at IS NULL AND NOT t.pending
      GROUP BY t.account_id
    `)),
    listPlaidFeeds(),
  ]);

  const statsByAccount = new Map(totals.rows.map(row => [row.accountId, row]));
  const staleBefore = Date.now() - PLAID_SYNC_STALE_MS;

  const rows: AccountRegisterRow[] = accounts.map((a) => {
    const checked = a.plaidItem?.lastSuccessfulUpdate;
    const balanceWarning = a.source !== "plaid" ? null :
      !checked ? "Bank check unavailable" :
      a.plaidItem?.status !== "active" || checked.getTime() < staleBefore ||
      !a.balanceAsOf || a.balanceAsOf.getTime() < staleBefore ? "Balance may be stale" : null;
    const stats = statsByAccount.get(a.id) ?? {
      count: 0,
      inbox: 0,
      sum: 0,
    };
    return {
      id: a.id,
      name: a.name,
      type: a.type,
      source: a.source,
      sourceLabel: sourceLabel(a.source),
      currency: a.currency,
      balance: a.balance,
      balanceWarning,
      balanceAsOf: (a.balanceAsOf ?? a.updatedAt).toISOString(),
      entityId: a.entityId,
      entityName: a.entity.name,
      unclearedCount: stats.count,
      inboxCount: stats.inbox,
      unclearedSum: Number(stats.sum),
      needsReconcile: stats.count > 0,
      plaidItemId: a.plaidItemId,
      institutionName: a.plaidItem?.institutionName ?? null,
      plaidItemStatus: a.plaidItem?.status ?? null,
      plaidItemUpdatedAt: a.plaidItem?.updatedAt.toISOString() ?? null,
    };
  });

  return {
    rows,
    entities: [
      ...new Map(
        accounts.map((a) => [a.entity.id, { id: a.entity.id, name: a.entity.name }]),
      ).values(),
    ].sort((a, b) => a.name.localeCompare(b.name)),
    feeds,
  };
}

export type AccountReconcileSummary = {
  account: {
    id: string;
    name: string;
    type: string;
    currency: string;
    entityName: string;
    source: string;
    institutionName: string | null;
  };
  accountBalance: number;
  balanceAsOf: string;
  unclearedCount: number;
  inboxCount: number;
  clearedCount: number;
  pendingCount: number;
  unclearedSum: number;
};

export type AccountReconcileLine = {
  id: string;
  date: string;
  amount: number;
  memo: string | null;
  type: string;
  categoryId: string | null;
  categoryName: string | null;
  status: "inbox" | "categorized";
  source: "Imported" | "Manual";
};

export async function getAccountReconcileView(accountId: string): Promise<{
  summary: AccountReconcileSummary;
  uncleared: AccountReconcileLine[];
  categories: { id: string; label: string }[];
} | null> {
  const [account, uncategorized, categories] = await Promise.all([
    prisma.account.findFirst({
      where: { id: accountId, isActive: true },
      include: {
        entity: { select: { name: true } },
        plaidItem: { select: { institutionName: true } },
      },
    }),
    prisma.category.findUnique({
      where: { slug: "uncategorized" },
      select: { id: true },
    }),
    prisma.category.findMany({
      where: { isArchived: false },
      select: {
        id: true,
        name: true,
        group: { select: { name: true } },
      },
      orderBy: [{ group: { sortOrder: "asc" } }, { sortOrder: "asc" }],
    }),
  ]);

  if (!account) return null;

  const uncategorizedId = uncategorized?.id ?? null;

  const [unclearedRows, clearedCount, pendingCount] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        accountId,
        reconciledAt: null,
        pending: false,
      },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      include: {
        category: { select: { id: true, name: true, slug: true, group: { select: { kind: true } } } },
      },
    }),
    prisma.transaction.count({
      where: { accountId, reconciledAt: { not: null }, pending: false },
    }),
    prisma.transaction.count({
      where: { accountId, pending: true },
    }),
  ]);

  const unclearedSum = sumMoney(unclearedRows.map(t => t.amount));
  let inboxCount = 0;
  const uncleared: AccountReconcileLine[] = unclearedRows.map((t) => {
    const inbox = isInboxCategory({
      categoryId: t.categoryId,
      categorySlug: t.category?.slug ?? null,
      groupKind: t.category?.group?.kind,
      uncategorizedId,
    });
    if (inbox) inboxCount += 1;
    return {
      id: t.id,
      date: t.date.toISOString(),
      amount: t.amount,
      memo: t.memo,
      type: t.type,
      categoryId: t.categoryId,
      categoryName: t.category?.name ?? null,
      status: inbox ? "inbox" : "categorized",
      source: t.plaidTxnId ? "Imported" : "Manual",
    };
  });

  return {
    summary: {
      account: {
        id: account.id,
        name: account.name,
        type: account.type,
        currency: account.currency,
        entityName: account.entity.name,
        source: account.source,
        institutionName: account.plaidItem?.institutionName ?? null,
      },
      accountBalance: account.balance,
      balanceAsOf: (account.balanceAsOf ?? account.updatedAt).toISOString(),
      unclearedCount: uncleared.length,
      inboxCount,
      clearedCount,
      pendingCount,
      unclearedSum,
    },
    uncleared,
    categories: categories.map((c) => ({
      id: c.id,
      label: `${c.group.name} · ${c.name}`,
    })),
  };
}
