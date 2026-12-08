import { withUserDb } from "@/lib/finance/db";
import {
  formatMoney,
  monthBounds,
  monthlyEquivalent,
} from "@/lib/finance/money";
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
}): Promise<MonthSpendSummary> {
  return withUserDb(input.userId, () =>
    computeMonthSpendSummary(input.year, input.month, input.accountId),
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

async function computeMonthSpendSummary(
  year: number,
  month: number,
  accountId?: string | null,
): Promise<MonthSpendSummary> {
  const { start, end } = monthBounds(year, month);
  const label = `${year}-${String(month).padStart(2, "0")}`;
  const scopedAccountId = accountId?.trim() || undefined;

  const rows = await prisma.transaction.groupBy({
    by: ["categoryId", "type"],
    where: {
      date: { gte: start, lt: end },
      type: { in: ["expense", "tax_payment"] },
      pending: false,
      ...(scopedAccountId ? { accountId: scopedAccountId } : {}),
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

  const byCategory = new Map<string, Acc>();

  for (const r of rows) {
    const sum = Number(r._sum.amount ?? 0);
    const amt = Math.abs(sum);
    if (amt < 0.0001) continue;

    const cat = r.categoryId ? catById.get(r.categoryId) : null;
    if (cat?.slug === "transfers" || cat?.slug === "credit-card-payments") {
      continue;
    }
    // Income / savings / debt / tax estimates are cash_only — not lifestyle spend.
    if (cat && cat.group.kind === "cash_only") {
      continue;
    }

    const groupKind = cat?.group.kind ?? "inbox";
    const groupName = cat?.group.name ?? "Inbox";
    const groupId = cat?.group.id ?? null;
    const name = cat?.name ?? "Uncategorized";
    const key = r.categoryId ?? `uncategorized:${r.type}`;
    const prev = byCategory.get(key);
    if (prev) {
      prev.amount += amt;
    } else {
      byCategory.set(key, {
        categoryId: r.categoryId,
        groupId,
        name,
        groupName,
        groupSort: cat?.group.sortOrder ?? 999,
        groupKind,
        amount: amt,
      });
    }
  }

  const categoryLines = [...byCategory.values()].filter(
    (c) => c.amount > 0.0001,
  );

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
      inboxSpent += c.amount;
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
    if (prev) prev.amount += c.amount;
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

  const totalSpent = categoryOut.reduce((s, c) => s + c.amount, 0);

  const [bills, billPaidRows, lifestyleCats] = await Promise.all([
    prisma.bill.findMany({
      where: { isActive: true },
      include: { category: { include: { group: true } } },
      orderBy: [{ nextDate: "asc" }, { name: "asc" }],
    }),
    prisma.transaction.groupBy({
      by: ["billId"],
      where: {
        billId: { not: null },
        date: { gte: start, lt: end },
        type: { in: ["expense", "tax_payment"] },
        pending: false,
        ...(scopedAccountId ? { accountId: scopedAccountId } : {}),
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
      .map((r) => [r.billId!, Math.abs(Number(r._sum.amount ?? 0))]),
  );

  const billLines: MonthSpendBill[] = bills.map((b) => {
    const monthlyExpected = monthlyEquivalent(b.amount, b.cadence);
    const monthPaid = paidByBill.get(b.id) ?? 0;
    return {
      id: b.id,
      name: b.name,
      amount: b.amount,
      amountLabel: formatMoney(b.amount),
      monthlyExpected,
      monthlyExpectedLabel: formatMoney(monthlyExpected),
      cadence: b.cadence,
      nextDate: b.nextDate?.toISOString() ?? null,
      nextDateLabel: b.nextDate
        ? b.nextDate.toLocaleDateString("en-US", {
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

  const billsMonthlyBurn = billLines.reduce(
    (s, b) => s + b.monthlyExpected,
    0,
  );
  const billsMonthPaid = billLines.reduce((s, b) => s + b.monthPaid, 0);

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
