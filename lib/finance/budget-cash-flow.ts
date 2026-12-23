import { budgetBillMatchWindowDays, outstandingBudgetBills, type BudgetBillPayment } from "./bill-forecast";
import { isHistoricalBudgetMonth } from "./budget";
import type { BudgetCashFlow, BudgetForecast, BudgetRow, BudgetSummary, BudgetTaxReserve } from "./budget-contract";
import { estimateBudgetTax } from "./budget-tax";
import { remainingGoalSetAside } from "./money-goals";
import { prisma } from "./prisma";
import { postedCashWhere, reportMonth, sumMoney } from "./report-policy";
import { loadBudgetTaxSources } from "./tax-estimator";

type PostedOutflow = BudgetBillPayment & {
  type: string;
  plaidReviewReason: string | null;
  category?: { group?: { slug: string } | null } | null;
};
type Goal = {
  categoryId: string | null;
  targetAmount: number;
  fundedAmount: number;
  monthlySetAside: number;
  monthlyFunding: Record<string, number>;
};

export function calculateBudgetCashFlow({
  bounds, forecast, tax, bills, goals, postings, rows,
}: {
  bounds: ReturnType<typeof reportMonth>;
  forecast: BudgetForecast | null;
  tax: BudgetTaxReserve;
  bills: Parameters<typeof outstandingBudgetBills>[0];
  goals: readonly Goal[];
  postings: readonly PostedOutflow[];
  rows: readonly Pick<BudgetRow, "categoryId" | "cashPlan">[];
}): BudgetCashFlow {
  const { start, end } = bounds;
  const monthKey = start.toISOString().slice(0, 7);
  const expectedIncome = forecast?.sources.length ? sumMoney(forecast.sources.map(s => s.expectedMonthly)) : null;
  const billPayments = postings.filter(p => p.type !== "refund" && !p.plaidReviewReason && p.amount < 0);
  const billByCategory = outstandingBudgetBills(bills, billPayments, bounds);
  const outstandingBills = sumMoney([...billByCategory.values()]);
  const postedByCategory = new Map<string, number>();
  const savingsPosted = new Map<string, number>();
  const postedOutflows = sumMoney(postings.filter(p => p.date >= start && p.date < end).map(p => {
    // Bank income doesn't reduce spending; explicit refunds and credits booked
    // against expenses do. Only an unpaired debit can be a savings cash outflow.
    const cash = -p.amount;
    if (p.categoryId && p.type !== "tax_payment") {
      postedByCategory.set(p.categoryId, sumMoney([postedByCategory.get(p.categoryId) ?? 0, cash]));
      if (!p.billId && p.category?.group?.slug === "savings-investments") {
        savingsPosted.set(p.categoryId, sumMoney([savingsPosted.get(p.categoryId) ?? 0, cash]));
      }
    }
    return cash;
  }));
  const savingsByCategory = new Map<string, number>();
  // A booked savings debit and a manually marked contribution can be the
  // same money. Allocate matching cash once, covering recorded funding first.
  for (const goal of goals) {
    if (!goal.categoryId || !savingsPosted.has(goal.categoryId)) continue;
    savingsPosted.set(goal.categoryId, Math.max(0, sumMoney([
      savingsPosted.get(goal.categoryId)!, -Math.max(0, goal.monthlyFunding[monthKey] ?? 0),
    ])));
  }
  const remainingSavings = sumMoney(goals.map(goal => {
    const remaining = remainingGoalSetAside(goal, goal.monthlyFunding[monthKey]);
    if (!goal.categoryId) return remaining;
    const posted = Math.max(0, savingsPosted.get(goal.categoryId) ?? 0);
    const uncovered = Math.max(0, sumMoney([remaining, -posted]));
    savingsPosted.set(goal.categoryId, Math.max(0, sumMoney([posted, -remaining])));
    savingsByCategory.set(goal.categoryId, sumMoney([savingsByCategory.get(goal.categoryId) ?? 0, uncovered]));
    return uncovered;
  }));
  const leftToSpend = expectedIncome == null || tax.applied == null ? null :
    sumMoney([expectedIncome, -tax.applied, -outstandingBills, -remainingSavings, -postedOutflows]);
  // Categories are spending limits, not another cash deduction. Bills and
  // savings already earmarked in a category also satisfy that part of its target.
  const remainingCategoryTargets = sumMoney(rows.map(row => Math.max(0, Math.min(row.cashPlan, sumMoney([
    row.cashPlan, -(postedByCategory.get(row.categoryId) ?? 0), -(billByCategory.get(row.categoryId) ?? 0),
    -(savingsByCategory.get(row.categoryId) ?? 0),
  ])))));
  return {
    historical: false, forecast, expectedIncome, tax, postedOutflows, outstandingBills, remainingSavings, leftToSpend,
    remainingCategoryTargets,
    categoryTargetExcess: leftToSpend == null ? null : Math.max(0, sumMoney([remainingCategoryTargets, -Math.max(0, leftToSpend)])),
  };
}

export async function buildBudgetCashFlow(summary: BudgetSummary, now = new Date()): Promise<BudgetCashFlow> {
  const { year, month, rows } = summary;
  const period = { year, month };
  const budget = await prisma.budget.findUnique({
    where: { year_month: period }, select: { incomeForecast: true },
  });
  const forecast = (budget?.incomeForecast ?? null) as BudgetForecast | null;
  if (isHistoricalBudgetMonth(period, now)) {
    // Older budgets have no snapshots of bill schedules, goal settings or tax
    // assumptions. Preserve their forecast inputs and posted category history,
    // but never backfill a misleading past balance using today's plan.
    return {
      historical: true, forecast,
      expectedIncome: forecast?.sources.length ? sumMoney(forecast.sources.map(s => s.expectedMonthly)) : null,
      tax: null, postedOutflows: null, outstandingBills: null, remainingSavings: null,
      leftToSpend: null, remainingCategoryTargets: null, categoryTargetExcess: null,
    };
  }
  const bounds = reportMonth(year, month);
  const window = budgetBillMatchWindowDays * 86_400_000;
  const [bills, goals, postings, { profile, events, changedPaymentIds }] = await Promise.all([
    prisma.bill.findMany({
      where: { isActive: true, amount: { gt: 0 }, nextDate: { not: null }, createdAt: { lt: bounds.end } },
      select: { id: true, categoryId: true, name: true, amount: true, nextDate: true, cadence: true },
    }) as Promise<Parameters<typeof outstandingBudgetBills>[0]>,
    prisma.moneyGoal.findMany({
      where: { isActive: true, kind: "save", createdAt: { lt: bounds.end } },
      select: { categoryId: true, monthlySetAside: true, targetAmount: true, fundedAmount: true, monthlyFunding: true },
      orderBy: [{ priority: "asc" }, { id: "asc" }],
    }) as Promise<Goal[]>,
    prisma.transaction.findMany({
      where: {
        ...postedCashWhere, type: { in: ["expense", "refund", "tax_payment"] },
        date: { gte: new Date(bounds.start.getTime() - window), lt: new Date(bounds.end.getTime() + window) },
      },
      select: {
        id: true, type: true, categoryId: true, billId: true, memo: true, date: true, amount: true, plaidReviewReason: true,
        category: { select: { group: { select: { slug: true } } } },
      },
    }) as Promise<PostedOutflow[]>,
    loadBudgetTaxSources(year),
  ]);
  return calculateBudgetCashFlow({
    bounds, forecast, tax: estimateBudgetTax(period, forecast, profile, events, changedPaymentIds, now),
    rows, bills, goals, postings,
  });
}
