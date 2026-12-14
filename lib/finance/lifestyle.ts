import { prisma } from "./prisma";
import { reportMonth, sumMoney } from "./report-policy";
import { incomeStatement } from "./reports";

export type CategoryActuals = {
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  groupId: string;
  groupName: string;
  groupSlug: string;
  groupKind: string;
  cashPlan: number;
  cashActual: number;
  lifestyleActual: number;
  reviewed: boolean;
};

export type MonthLifestyle = {
  year: number;
  month: number;
  lifestyleCost: number;
  cashPaid: number;
  taxCash: number;
  incomeCash: number;
  savingsRateCash: number | null;
  savingsRateLifestyle: number | null;
  rows: CategoryActuals[];
  unreviewedGroups: string[];
};

/**
 * Lifestyle actual = cash spent in lifestyle categories this month.
 * Cash plan comes from budget lines. Bills are for due-date tracking only.
 */
export async function computeMonthLifestyle(
  year: number,
  month: number,
  scope: { entityId?: string; accountId?: string } = {},
): Promise<MonthLifestyle> {
  const { start, end } = reportMonth(year, month);

  const groups = await prisma.categoryGroup.findMany({
    orderBy: { sortOrder: "asc" },
    include: {
      categories: {
        orderBy: { sortOrder: "asc" },
      },
    },
  });

  const budget = await prisma.budget.findUnique({
    where: { year_month: { year, month } },
    include: { lines: true },
  });
  const planByCat = new Map(budget?.lines.map((l) => [l.categoryId, l]) ?? []);

  const pnl = await incomeStatement({ from: start, to: end, ...scope });
  const expenseByCategory = new Map(pnl.expenses.map((line) => [line.categoryId, line.amount]));
  const taxByCategory = new Map(pnl.taxes.map((line) => [line.categoryId, line.amount]));

  const rows: CategoryActuals[] = [];
  for (const g of groups) {
    if (g.kind === "inbox") continue;
    for (const c of g.categories) {
      if (["transfers", "credit-card-payments", "uncategorized"].includes(c.slug)) continue;
      const expenseCash = (g.slug === "taxes" ? taxByCategory : expenseByCategory).get(c.id) ?? 0;
      const lifestyle = g.kind === "lifestyle" && g.slug !== "taxes" ? expenseCash : 0;
      const line = planByCat.get(c.id);
      if (c.isArchived && !line && !expenseCash) continue;
      const row: CategoryActuals = {
        categoryId: c.id,
        categoryName: c.name,
        categorySlug: c.slug,
        groupId: g.id,
        groupName: g.name,
        groupSlug: g.slug,
        groupKind: g.kind,
        cashPlan: line?.cashPlan ?? 0,
        cashActual: expenseCash,
        lifestyleActual: lifestyle,
        reviewed: line?.reviewed ?? false,
      };
      rows.push(row);

    }
  }

  const lifestyleCost = sumMoney(rows.map((row) => row.lifestyleActual));
  const { totalIncome: incomeCash, totalTaxes: taxCash, totalExpenses: cashPaid } = pnl;

  const savingsRateCash =
    incomeCash > 0 ? (incomeCash - cashPaid - taxCash) / incomeCash : null;
  const savingsRateLifestyle =
    incomeCash > 0 ? (incomeCash - lifestyleCost - taxCash) / incomeCash : null;

  const unreviewedGroups: string[] = [];
  for (const g of groups) {
    if (g.kind === "inbox") continue;
    const groupRows = rows.filter((r) => r.groupId === g.id);
    if (groupRows.length === 0) continue;
    const allZero = groupRows.every(
      (r) => r.cashActual === 0 && r.lifestyleActual === 0 && r.cashPlan === 0,
    );
    const anyReviewed = groupRows.some((r) => r.reviewed);
    if (allZero && !anyReviewed) unreviewedGroups.push(g.name);
  }

  return {
    year,
    month,
    lifestyleCost,
    cashPaid,
    taxCash,
    incomeCash,
    savingsRateCash,
    savingsRateLifestyle,
    rows,
    unreviewedGroups,
  };
}
