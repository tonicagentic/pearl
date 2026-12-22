import { formatReportMoney, reportMonth } from "./report-policy";

export type BudgetMonth = { year: number; month: number };
export type BudgetTarget = { categoryId: string; cashPlan: number };
export type BudgetSuggestion = BudgetTarget & { previousCashPlan: number };
export type BudgetChange = BudgetMonth & (
  | ({ action: "set_target" } & BudgetTarget)
  | { action: "apply_median_budget"; selected: BudgetSuggestion[] }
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
