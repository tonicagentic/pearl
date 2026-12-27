import { formatReportMoney, reportMonth, sumMoney } from "./report-policy";
import type { FinanceIncomeSource } from "./db/schema/finance";

export type BudgetMonth = { year: number; month: number };
export type BudgetTarget = { categoryId: string; cashPlan: number };
export type BudgetSuggestion = BudgetTarget & { previousCashPlan: number };
// Keep cents exact after annualizing and adding the maximum 30 sources.
export const budgetForecastAmountLimit = 1e10;
export const budgetIncomeCharacters = ["w2", "schedule_c", "interest", "support", "other"] as const;
export type BudgetIncomeCharacter = typeof budgetIncomeCharacters[number];
// Same name, monthly amount and tax character as Income Sources; the amount
// here is spendable cash and the data belongs only to its budget month.
export type BudgetIncomeSource = Omit<Pick<FinanceIncomeSource, "name" | "expectedMonthly" | "taxCharacter">, "expectedMonthly" | "taxCharacter"> & {
  expectedMonthly: number;
  taxCharacter: BudgetIncomeCharacter;
  taxableMonthly: number | null;
  federalWithholding: number | null;
  stateWithholding: number | null;
  localWithholding: number | null;
};
export type BudgetForecastInput = {
  sources: BudgetIncomeSource[];
  manualReserve: number | null;
};
export type BudgetForecast = BudgetForecastInput & { revision: number };
export type BudgetTaxReserve = {
  status: "estimate" | "partial" | "unavailable";
  monthlyEstimate: number | null;
  applied: number | null;
  year: number;
  filingStatus: string | null;
  residentState: string | null;
  residentLocality: string | null;
  notes: string[];
};
export type BudgetCashFlow = {
  historical: boolean;
  forecast: BudgetForecast | null;
  expectedIncome: number | null;
  tax: BudgetTaxReserve | null;
  postedOutflows: number | null;
  outstandingBills: number | null;
  remainingSavings: number | null;
  leftToSpend: number | null;
  remainingCategoryTargets: number | null;
  categoryTargetExcess: number | null;
};
export type BudgetChange = BudgetMonth & (
  | ({ action: "set_target" } & BudgetTarget)
  | { action: "apply_median_budget"; selected: BudgetSuggestion[] }
  | ({ action: "set_forecast"; revision: number } & BudgetForecastInput)
);

export type BudgetRow = BudgetTarget & {
  name: string;
  groupName: string;
  archived: boolean;
  reviewed: boolean;
  actual: number;
  remaining: number;
};

export type BudgetSummary = BudgetMonth & {
  rows: BudgetRow[];
  planned: number;
  actual: number;
  remaining: number;
  inboxSpent: number;
  suggestions: BudgetSuggestion[];
  cashFlow?: BudgetCashFlow;
};

export function shiftBudgetMonth({ year, month }: BudgetMonth, delta: number) {
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

export function budgetMonthLabel({ year, month }: BudgetMonth) {
  return new Date(year, month - 1, 1).toLocaleDateString("en-US", {
    month: "long", year: "numeric",
  });
}

export function budgetBalance(remaining: number) {
  return `${formatReportMoney(Math.abs(remaining))} ${remaining < 0 ? "over" : "left"}`;
}

export function budgetSections(data: BudgetSummary) {
  const active = data.rows.filter(r => r.cashPlan || r.actual || r.reviewed || r.archived);
  const unused = data.rows.filter(r => !r.cashPlan && !r.actual && !r.reviewed && !r.archived);
  const categories = new Map(data.rows.map(r => [r.categoryId, r]));
  const suggestions = data.suggestions.map(suggestion => ({
    suggestion,
    category: categories.get(suggestion.categoryId)!,
  }));
  return { active, unused, suggestions };
}

export function hasBudgetTarget(row: Pick<BudgetRow, "cashPlan" | "reviewed">) {
  return row.cashPlan > 0 || row.reviewed;
}

export function groupBudgetRows(rows: readonly BudgetRow[]) {
  const groups = new Map<string, BudgetRow[]>();
  for (const row of rows) {
    const list = groups.get(row.groupName);
    if (list) list.push(row);
    else groups.set(row.groupName, [row]);
  }
  return [...groups].map(([name, items]) => ({
    name,
    rows: items,
    planned: sumMoney(items.map(r => r.cashPlan)),
    actual: sumMoney(items.map(r => r.actual)),
  }));
}

/** Over/left only counts categories that have a target. */
export function budgetTargets(data: Pick<BudgetSummary, "rows">) {
  const targeted = data.rows.filter(hasBudgetTarget);
  const untargeted = data.rows.filter(r => !hasBudgetTarget(r) && (r.actual !== 0 || r.archived));
  const unused = data.rows.filter(r => !hasBudgetTarget(r) && r.actual === 0 && !r.archived);
  const planned = sumMoney(targeted.map(r => r.cashPlan));
  const actual = sumMoney(targeted.map(r => r.actual));
  return {
    targeted, untargeted, unused, planned, actual,
    remaining: sumMoney([planned, -actual]),
    untargetedActual: sumMoney(untargeted.map(r => r.actual)),
  };
}

export function budgetTransactionsQuery(
  { year, month }: BudgetMonth,
  filter: { categoryId: string } | { inboxOnly: "1" } | Record<string, never> = {},
) {
  const { start, end } = reportMonth(year, month);
  return new URLSearchParams({
    year: String(year),
    month: String(month),
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
    spendOnly: "1",
    ...filter,
  }).toString();
}
