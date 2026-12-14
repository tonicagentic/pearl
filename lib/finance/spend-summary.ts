import { withUserDb } from "@/lib/finance/db";
import { billMonthlyEquivalent } from "@/lib/finance/future-math";
import {
  formatReportMoney as formatMoney,
  postedCashWhere,
  reportMonth,
  spendWhere,
  sumMoney,
} from "@/lib/finance/report-policy";
import { prisma } from "@/lib/finance/prisma";

export type MonthSpendCategory = {
  categoryId: string | null;
  groupId: string | null;
  name: string;
  groupName: string;
  amount: number;
};

export type MonthSpendGroup = {
  groupId: string | null;
  name: string;
  amount: number;
};

export type MonthSpendBill = {
  id: string;
  isActive: boolean;
  name: string;
  amount: number;
  amountLabel: string;
  monthlyExpected: number;
  monthlyExpectedLabel: string;
  cadence: string;
  nextDate: string | null;
  nextDateLabel: string | null;
  categoryId: string;
  categoryName: string;
  groupName: string;
  monthPaid: number;
  monthPaidLabel: string;
};

export type MonthSpendSummary = {
  year: number;
  month: number;
  label: string;
  from: string;
  to: string;
  /** Categorized lifestyle spend only (excludes Inbox + pending). */
  totalSpent: number;
  totalSpentLabel: string;
  /** Uncategorized / Inbox expense in the month (cleared from headline). */
  inboxSpent: number;
  inboxSpentLabel: string;
  groups: MonthSpendGroup[];
  categories: MonthSpendCategory[];
  bills: MonthSpendBill[];
  billsMonthlyBurn: number;
  billsMonthlyBurnLabel: string;
  billsMonthPaid: number;
  billsMonthPaidLabel: string;
  billCategoryOptions: Array<{ id: string; label: string }>;
};

/**
 * Lean month spend rollup for the Finances Sankey: one groupBy + one category
 * lookup. Settled expense on lifestyle groups only — Inbox and pending are
 * tracked separately so the headline total is trustworthy.
 */
export async function getMonthSpendSummary(input: {
  userId: string;
  year: number;
  month: number;
  accountId?: string | null;
  entityId?: string | null;
}): Promise<MonthSpendSummary> {
  return withUserDb(input.userId, () =>
    computeMonthSpendSummary(input.year, input.month, input.accountId, input.entityId),
  );
}

function isInboxCategory(opts: {
  categoryId: string | null;
  slug: string | null | undefined;
  groupKind: string | null | undefined;
}): boolean {
  if (!opts.categoryId) return true;
  if (opts.slug === "uncategorized") return true;
  if (opts.groupKind === "inbox") return true;
  return false;
}

/** For callers already inside withUserDb. */
export async function computeMonthSpendSummary(
  year: number,
  month: number,
  accountId?: string | null,
  entityId?: string | null,
): Promise<MonthSpendSummary> {
  const { start, end } = reportMonth(year, month);
  const label = `${year}-${String(month).padStart(2, "0")}`;
  const scope = {
    date: { gte: start, lt: end },
    accountId: accountId?.trim() || undefined,
    entityId: entityId?.trim() || undefined,
  };

  const rows = await prisma.transaction.groupBy({
    by: ["categoryId"],
    where: {
      ...scope,
      OR: [spendWhere(), spendWhere(true)],
    },
    _sum: { amount: true },
  });

  const categoryIds = [
    ...new Set(
      rows.map((r) => r.categoryId).filter((id): id is string => Boolean(id)),
    ),
  ];

  const categories =
    categoryIds.length === 0
      ? []
      : await prisma.category.findMany({
          where: { id: { in: categoryIds } },
          select: {
            id: true,
            name: true,
            slug: true,
            group: {
              select: {
                id: true,
                name: true,
                slug: true,
                kind: true,
                sortOrder: true,
              },
            },
          },
        });
  const catById = new Map(categories.map((c) => [c.id, c]));

  type Acc = {
    categoryId: string | null;
    groupId: string | null;
    name: string;
    groupName: string;
    groupSort: number;
    groupKind: string | null;
    amount: number;
  };

  const categoryLines: Acc[] = [];

  for (const r of rows) {
    const amt = -Number(r._sum.amount ?? 0);
    if (!amt) continue;
    const cat = r.categoryId ? catById.get(r.categoryId) : null;
    categoryLines.push({
      categoryId: r.categoryId,
      groupId: cat?.group.id ?? null,
      name: cat?.name ?? "Uncategorized",
      groupName: cat?.group.name ?? "Inbox",
      groupSort: cat?.group.sortOrder ?? 999,
      groupKind: cat?.group.kind ?? "inbox",
      amount: amt,
    });
  }

  let inboxSpent = 0;
  const lifestyleLines: Acc[] = [];
  for (const c of categoryLines) {
    if (
      isInboxCategory({
        categoryId: c.categoryId,
        slug: c.categoryId
          ? catById.get(c.categoryId)?.slug
          : "uncategorized",
        groupKind: c.groupKind,
      })
    ) {
      inboxSpent = sumMoney([inboxSpent, c.amount]);
      continue;
    }
    lifestyleLines.push(c);
  }

  const groupMap = new Map<
    string,
    { groupId: string | null; name: string; amount: number; sort: number }
  >();
  for (const c of lifestyleLines) {
    const gKey = c.groupId ?? `name:${c.groupName}`;
    const prev = groupMap.get(gKey);
    if (prev) prev.amount = sumMoney([prev.amount, c.amount]);
    else {
      groupMap.set(gKey, {
        groupId: c.groupId,
        name: c.groupName,
        amount: c.amount,
        sort: c.groupSort,
      });
    }
  }

  const groups = [...groupMap.values()]
    .sort((a, b) => b.amount - a.amount || a.sort - b.sort)
    .map(({ groupId, name, amount }) => ({ groupId, name, amount }));

  const categoryOut = lifestyleLines
    .sort((a, b) => b.amount - a.amount)
    .map(({ categoryId, groupId, name, groupName, amount }) => ({
      categoryId,
      groupId,
      name,
      groupName,
      amount,
    }));

  const totalSpent = sumMoney(categoryOut.map((c) => c.amount));

  const [bills, billPaidRows, lifestyleCats] = await Promise.all([
    prisma.bill.findMany({
      include: { category: { include: { group: true } } },
      orderBy: [{ nextDate: "asc" }, { name: "asc" }],
    }),
    prisma.transaction.groupBy({
      by: ["billId"],
      where: {
        ...postedCashWhere,
        ...scope,
        billId: { not: null },
      },
      _sum: { amount: true },
    }),
    prisma.category.findMany({
      where: { isArchived: false, group: { kind: "lifestyle" } },
      include: { group: true },
      orderBy: [{ group: { sortOrder: "asc" } }, { sortOrder: "asc" }],
    }),
  ]);

  const paidByBill = new Map(
    billPaidRows
      .filter((r) => r.billId)
      .map((r) => [r.billId!, -Number(r._sum.amount ?? 0)]),
  );

  const billLines: MonthSpendBill[] = bills.filter((b) => b.isActive || paidByBill.has(b.id)).map((b) => {
    const monthlyExpected = b.isActive ? sumMoney([billMonthlyEquivalent(b.amount, b.cadence)]) : 0;
    const monthPaid = paidByBill.get(b.id) ?? 0;
    return {
      id: b.id,
      isActive: b.isActive,
      name: b.name,
      amount: b.amount,
      amountLabel: formatMoney(b.amount),
      monthlyExpected,
      monthlyExpectedLabel: formatMoney(monthlyExpected),
      cadence: b.cadence,
      nextDate: b.isActive ? b.nextDate?.toISOString() ?? null : null,
      nextDateLabel: b.isActive && b.nextDate
        ? b.nextDate.toLocaleDateString("en-US", {
            timeZone: "UTC",
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : null,
      categoryId: b.categoryId,
      categoryName: b.category.name,
      groupName: b.category.group.name,
      monthPaid,
      monthPaidLabel: formatMoney(monthPaid),
    };
  });

  const billsMonthlyBurn = sumMoney(billLines.map((b) => b.monthlyExpected));
  const billsMonthPaid = sumMoney(billLines.map((b) => b.monthPaid));

  return {
    year,
    month,
    label,
    from: start.toISOString(),
    to: end.toISOString(),
    totalSpent,
    totalSpentLabel: formatMoney(totalSpent),
    inboxSpent,
    inboxSpentLabel: formatMoney(inboxSpent),
    groups,
    categories: categoryOut,
    bills: billLines,
    billsMonthlyBurn,
    billsMonthlyBurnLabel: formatMoney(billsMonthlyBurn),
    billsMonthPaid,
    billsMonthPaidLabel: formatMoney(billsMonthPaid),
    billCategoryOptions: lifestyleCats.map((c) => ({
      id: c.id,
      label: `${c.group.name} · ${c.name}`,
    })),
  };
}
