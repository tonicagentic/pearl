import { z } from "zod";

import {
  budgetForecastAmountLimit,
  budgetIncomeCharacters,
  shiftBudgetMonth,
  type BudgetChange,
  type BudgetForecast,
  type BudgetMonth,
  type BudgetSummary,
  type BudgetTarget,
} from "./budget-contract";
import { prisma } from "./prisma";
import { budgetCategories, reportMonth, spendWhere, sumMoney } from "./report-policy";

export const budgetMonthSchema = z.strictObject({
  year: z.int().min(2000).max(2100),
  month: z.int().min(1).max(12),
});
const dollars = z.number().nonnegative().lt(1e12).refine(n => sumMoney([n]) === n);
const forecastDollars = dollars.refine(n => n < budgetForecastAmountLimit);
const signedDollars = z.number().refine(n => forecastDollars.safeParse(Math.abs(n)).success);
const forecastSource = z.strictObject({
  name: z.string().trim().min(1).max(100),
  taxCharacter: z.enum(budgetIncomeCharacters),
  expectedMonthly: forecastDollars,
  taxableMonthly: signedDollars.nullable(),
  federalWithholding: forecastDollars.nullable(),
  stateWithholding: forecastDollars.nullable(),
  localWithholding: forecastDollars.nullable(),
}).refine(source => {
  const { taxCharacter, taxableMonthly, federalWithholding, stateWithholding, localWithholding } = source;
  const withholdings = [federalWithholding, stateWithholding, localWithholding];
  if (taxCharacter === "w2") {
    return taxableMonthly == null || (taxableMonthly >= 0 &&
      sumMoney([source.expectedMonthly, ...withholdings.map(n => n ?? 0)]) <= taxableMonthly);
  }
  return withholdings.every(n => n == null) && (taxCharacter === "schedule_c" || taxableMonthly == null);
});
const target = { categoryId: z.string().trim().min(1), cashPlan: dollars };
export const budgetChangeSchema = z.discriminatedUnion("action", [
  budgetMonthSchema.extend({ action: z.literal("set_target"), ...target }),
  budgetMonthSchema.extend({
    action: z.literal("apply_median_budget"),
    selected: z.array(z.strictObject({ ...target, previousCashPlan: dollars })).min(1),
  }),
  budgetMonthSchema.extend({
    action: z.literal("set_forecast"),
    revision: z.int().nonnegative(),
    sources: z.array(forecastSource).max(30),
    manualReserve: forecastDollars.nullable(),
  }),
]);

export class BudgetError extends Error {}

export function isHistoricalBudgetMonth({ year, month }: BudgetMonth, now = new Date()) {
  return year * 12 + month < now.getUTCFullYear() * 12 + now.getUTCMonth() + 1;
}

// Match Spend's single pass over the month. The two branches are disjoint:
// only the lifestyle category IDs are eligible for targets or suggestions.
async function monthlySpend({ year, month }: BudgetMonth) {
  const { start, end } = reportMonth(year, month);
  const totals = await prisma.transaction.groupBy({
    by: ["categoryId"],
    where: { OR: [spendWhere(), spendWhere(true)], date: { gte: start, lt: end } },
    _sum: { amount: true },
  });
  return new Map(totals.map(r => [r.categoryId, sumMoney([-Number(r._sum.amount)])]));
}

/** Read only. Missing history is not a zero-spend month. */
export async function budgetMedians(period: BudgetMonth, eligible?: ReadonlySet<string>) {
  const months = [-1, -2, -3].map(delta => shiftBudgetMonth(period, delta));
  const history = await Promise.all(months.map(m => monthlySpend(m)));
  const ids = eligible ?? new Set((await prisma.category.findMany({
    where: budgetCategories, select: { id: true },
  })).map(c => c.id));
  const byCategory = new Map<string, { amounts: number[]; median: number; confidence: number }>();
  for (const id of history[0]!.keys()) {
    if (!ids.has(id) || !history.every(m => m.has(id))) continue;
    const amounts = history.map(m => m.get(id)!);
    const median = [...amounts].sort((a, b) => a - b)[1]!;
    if (median <= 0) continue;
    const mean = sumMoney(amounts) / amounts.length;
    const variance = amounts.reduce((s, a) => s + (a - mean) ** 2, 0) / (amounts.length - 1);
    const cv = Math.sqrt(variance) / median;
    byCategory.set(id, { amounts, median, confidence: cv <= 0.25 ? 0.92 : cv <= 0.4 ? 0.8 : 0.65 });
  }
  return { months, byCategory };
}

/** No account or entity dimension exists on a monthly budget. */
export async function buildBudgetSummary({ year, month }: BudgetMonth): Promise<BudgetSummary> {
  const period = { year, month };
  const categories = await prisma.category.findMany({
    where: budgetCategories,
    include: { group: true },
    orderBy: [{ group: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
  });
  const eligible = new Set(categories.map(c => c.id));
  const [budget, spend, history] = await Promise.all([
    prisma.budget.findUnique({ where: { year_month: period }, include: { lines: true } }),
    monthlySpend(period),
    budgetMedians(period, eligible),
  ]);
  const lines = new Map(budget?.lines.map(line => [line.categoryId, line]));
  const rows: BudgetSummary["rows"] = [];
  const suggestions: BudgetSummary["suggestions"] = [];
  for (const category of categories) {
    const categoryId = category.id;
    const line = lines.get(categoryId);
    if (category.isArchived && !line && !spend.has(categoryId)) continue;
    const cashPlan = line?.cashPlan ?? 0;
    const actual = spend.get(categoryId) ?? 0;
    rows.push({
      categoryId, name: category.name, groupName: category.group.name,
      archived: category.isArchived, reviewed: line?.reviewed ?? false,
      cashPlan, actual, remaining: sumMoney([cashPlan, -actual]),
    });
    const median = history.byCategory.get(categoryId)?.median;
    if (!category.isArchived && median && median !== cashPlan && median < 1e12) {
      suggestions.push({ categoryId, previousCashPlan: cashPlan, cashPlan: median });
    }
  }
  const planned = sumMoney(rows.map(r => r.cashPlan));
  const actual = sumMoney(rows.map(r => r.actual));
  return {
    ...period, rows, planned, actual, remaining: sumMoney([planned, -actual]),
    inboxSpent: sumMoney([...spend].filter(([id]) => !eligible.has(id)).map(([, amount]) => amount)),
    suggestions,
  };
}

/** Automatic writes must never replace a reviewed line, including a deliberate $0. */
export async function setAutomaticTarget(budgetId: string, categoryId: string, cashPlan: number) {
  const key = { budgetId, categoryId };
  const inserted = await prisma.budgetLine.createMany({
    data: [{ ...key, cashPlan, reviewed: false }], skipDuplicates: true,
  });
  if (inserted.count) return true;
  const updated = await prisma.budgetLine.updateMany({
    where: { ...key, reviewed: false }, data: { cashPlan },
  });
  return updated.count > 0;
}

/** Run inside withUserDb; throw out of the transaction on any invalid selection. */
export async function saveBudgetChange(change: BudgetChange, now = new Date()) {
  const { year, month } = change;
  const period = { year, month };
  if (change.action === "set_forecast") {
    if (isHistoricalBudgetMonth(period, now)) {
      throw new BudgetError("Expected income can only be edited for current or future months.");
    }
    // The existing per-month row lock also serializes edits from multiple devices.
    const budget = await prisma.budget.upsert({
      where: { year_month: period }, create: period, update: { updatedAt: now },
    });
    if ((budget.incomeForecast?.revision ?? 0) !== change.revision) {
      throw new BudgetError("Expected income changed. Reopen the editor and review the latest amounts.");
    }
    const forecast: BudgetForecast = {
      revision: change.revision + 1, sources: change.sources, manualReserve: change.manualReserve,
    };
    await prisma.budget.update({ where: { id: budget.id }, data: { incomeForecast: { set: forecast } } });
    return { budgetId: budget.id };
  }
  const targets: BudgetTarget[] = change.action === "set_target" ? [change] : change.selected;
  const ids = new Set(targets.map(t => t.categoryId));
  if (ids.size !== targets.length) throw new BudgetError("Select each category only once.");
  const categories = await prisma.category.findMany({
    where: { ...budgetCategories, isArchived: false, id: { in: [...ids] } },
    select: { id: true },
  });
  if (categories.length !== ids.size) throw new BudgetError("Choose an active spending category.");

  // Lock the month before rechecking the preview and applying the whole selection.
  const budget = await prisma.budget.upsert({
    where: { year_month: period }, create: period, update: { updatedAt: new Date() },
  });
  if (change.action === "apply_median_budget") {
    const { suggestions } = await buildBudgetSummary(period);
    const expected = new Map(suggestions.map(s => [s.categoryId, s]));
    for (const selection of change.selected) {
      const current = expected.get(selection.categoryId);
      if (!current || current.cashPlan !== selection.cashPlan ||
          current.previousCashPlan !== selection.previousCashPlan) {
        throw new BudgetError("Budget or spending changed. Refresh and review the suggestions again.");
      }
    }
  }
  for (const { categoryId, cashPlan } of targets) {
    const key = { budgetId: budget.id, categoryId };
    const values = { cashPlan, reviewed: true };
    await prisma.budgetLine.upsert({
      where: { budgetId_categoryId: key }, create: { ...key, ...values }, update: values,
    });
  }
  return { budgetId: budget.id };
}
