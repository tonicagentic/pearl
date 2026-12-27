import { formatReportMoney as money, postedRunningBalances, reportMonth, sumMoney } from "@/lib/finance/report-policy";
import { summarizeUpcoming } from "@/lib/finance/upcoming-summary";
import type {
  FinanceAccount, FinanceBill, FinancesTransaction as Row, IncomeStatementLine,
  IncomeStatementPayload, MonthSpendCategory, MonthSpendSummary, PlanSummaryPayload,
} from "../finances-client";

export function inbox(row: Row) {
  return !row.category || row.category.slug === "uncategorized" || row.category.groupKind === "inbox";
}

// Keep these predicates aligned with lib/finance/report-policy. A pending
// outbox edit is not the same as a pending bank authorization.
export function posted(row: Row) {
  return !row.pending && row.currency === "USD" && !row.transferPairId && !row.counterpartyAccount &&
    !["transfers", "credit-card-payments"].includes(row.category?.slug ?? "") &&
    ["expense", "income", "refund", "tax_payment"].includes(row.type);
}

function spend(row: Row, uncategorized: boolean) {
  return posted(row) && (uncategorized ? inbox(row) && row.type === "expense"
    : !inbox(row) && row.type !== "tax_payment" && row.category?.groupKind === "lifestyle" && row.category.groupSlug !== "taxes");
}

export function ordered(rows: Row[]) {
  return rows.sort((a, b) => b.date.localeCompare(a.date) || (a.id === b.id ? 0 : a.id < b.id ? 1 : -1));
}

export function filterHistory(rows: Row[], params: URLSearchParams, accounts: FinanceAccount[]) {
  const get = (key: string) => params.get(key);
  const accountId = get("accountId");
  const account = accounts.find(a => a.id === accountId);
  const year = Number(get("year")), month = Number(get("month"));
  const period = year && month && !get("from") && !get("to") ? reportMonth(year, month) : null;
  const start = period?.start.toISOString() ?? get("from");
  const end = period?.end.toISOString() ?? get("to");
  const group = get("groupName");
  const isInbox = group?.toLowerCase() === "inbox" || ["1", "true"].includes(get("inboxOnly") ?? "");
  const spendOnly = ["1", "true"].includes(get("spendOnly") ?? "");
  const q = get("q")?.trim().toLowerCase();
  const scoped = accountId ? rows.filter(r => r.account?.id === accountId) : rows;
  const balances = account && account.balance != null ? postedRunningBalances(
    { type: account.type, balance: account.balance },
    scoped.map(r => ({ id: r.id, amount: r.amount, pending: !!r.pending })),
  ) : null;
  return scoped.filter(row => {
    const category = row.category;
    if ((start && row.date < start) || (end && row.date >= end)) return false;
    if (get("entityId") && row.entityId !== get("entityId")) return false;
    if (get("type") && row.type !== get("type")) return false;
    if (get("categoryId") && category?.id !== get("categoryId")) return false;
    if (get("groupId") && category?.groupId !== get("groupId")) return false;
    if (group && !isInbox && category?.groupName !== group) return false;
    if (spendOnly ? !spend(row, isInbox) : isInbox && !inbox(row)) return false;
    return !q || [row.memo, row.merchant?.name, row.contact?.name, row.why, category?.name, row.account?.name]
      .some(value => value?.toLowerCase().includes(q));
  }).map(row => balances ? { ...row, balanceAfter: balances.get(row.id),
    balanceAfterLabel: money(balances.get(row.id)!, { currency: account!.currency }) } : row);
}

export function monthly(amount: number, cadence: string) {
  const periods: Record<string, number> = { annual: 12, semi_annual: 6, quarterly: 3, weekly: 12 / 52 };
  return cadence === "one_time" ? 0 : sumMoney([amount / (periods[cadence] ?? 1)]);
}

export function localSpend(
  rows: Row[], bills: FinanceBill[], billCategoryOptions: MonthSpendSummary["billCategoryOptions"],
  year: number, month: number, accountId?: string, entityId?: string,
): MonthSpendSummary {
  const { start, end } = reportMonth(year, month);
  const from = start.toISOString(), to = end.toISOString();
  const byCategory = new Map<string, MonthSpendCategory>();
  const paid = new Map<string, number>();
  let inboxSpent = 0;
  for (const r of rows) {
    if (r.date < from || r.date >= to || !posted(r) || (accountId && r.account?.id !== accountId) ||
      (entityId && r.entityId !== entityId)) continue;
    if (r.billId) paid.set(r.billId, sumMoney([paid.get(r.billId) ?? 0, -r.amount]));
    if (spend(r, true)) inboxSpent = sumMoney([inboxSpent, -r.amount]);
    const c = r.category;
    if (!c || !spend(r, false)) continue;
    byCategory.set(c.id, { categoryId: c.id, name: c.name, groupId: c.groupId ?? null, groupName: c.groupName ?? "",
      amount: sumMoney([byCategory.get(c.id)?.amount ?? 0, -r.amount]) });
  }
  const categories = [...byCategory.values()].filter(c => c.amount).sort((a, b) => b.amount - a.amount);
  const groups: MonthSpendSummary["groups"] = [];
  for (const c of categories) {
    const group = groups.find(g => g.groupId === c.groupId);
    if (group) group.amount = sumMoney([group.amount, c.amount]);
    else groups.push({ groupId: c.groupId, name: c.groupName, amount: c.amount });
  }
  groups.sort((a, b) => b.amount - a.amount);
  const billRows = bills.filter(b => b.isActive || paid.has(b.id)).map(b => {
    const monthPaid = paid.get(b.id) ?? 0;
    const monthlyExpected = b.isActive ? monthly(b.amount, b.cadence) : 0;
    return { ...b, monthPaid, monthPaidLabel: money(monthPaid), monthlyExpected, monthlyExpectedLabel: money(monthlyExpected),
      nextDateLabel: b.isActive ? b.nextDateLabel : null, nextDate: b.isActive ? b.nextDate : null,
      categoryId: b.category.id, categoryName: b.category.name, groupName: b.category.groupName };
  });
  const totalSpent = sumMoney(categories.map(c => c.amount));
  const billsMonthPaid = sumMoney(billRows.map(b => b.monthPaid));
  const billsMonthlyBurn = sumMoney(billRows.map(b => b.monthlyExpected));
  return { from, to, year, month, label: from.slice(0, 7), totalSpent, totalSpentLabel: money(totalSpent),
    inboxSpent, inboxSpentLabel: money(inboxSpent), groups, categories, bills: billRows, billsMonthPaid,
    billsMonthPaidLabel: money(billsMonthPaid), billsMonthlyBurn, billsMonthlyBurnLabel: money(billsMonthlyBurn),
    billCategoryOptions };
}

export function localIncome(rows: Row[], year: number, month?: number,
  scope?: { accountId?: string; entityId?: string }): IncomeStatementPayload {
  const now = new Date();
  const from = new Date(Date.UTC(year, month ? month - 1 : 0, 1)).toISOString();
  const to = new Date(!month && year === now.getUTCFullYear()
    ? Date.UTC(year, now.getUTCMonth(), now.getUTCDate() + 1) : Date.UTC(year, month ?? 12, 1)).toISOString();
  const included = rows.filter(r => r.date >= from && r.date < to && posted(r) &&
    (!scope?.accountId || scope.accountId === r.account?.id) && (!scope?.entityId || scope.entityId === r.entityId));
  const buckets = { income: new Map<string, IncomeStatementLine>(), expenses: new Map<string, IncomeStatementLine>(),
    taxes: new Map<string, IncomeStatementLine>() };
  for (const r of included) {
    const c = r.category;
    const tax = r.type === "tax_payment" || c?.groupSlug === "taxes";
    const revenue = !tax && r.type === "income" && !(c?.groupKind === "lifestyle" && c.slug !== "uncategorized");
    const bucket = tax ? buckets.taxes : revenue ? buckets.income : buckets.expenses;
    const key = c?.id ?? "";
    const amount = sumMoney([bucket.get(key)?.amount ?? 0, revenue ? r.amount : -r.amount]);
    bucket.set(key, { categoryId: c?.id ?? null, code: c?.code ?? null, groupName: c?.groupName ?? (tax ? "Taxes" : "Inbox"),
      name: c?.name ?? (tax ? "Tax payments" : revenue ? "Uncategorized income" : "Uncategorized expense"),
      amount, amountLabel: money(amount) });
  }
  const lines = (map: Map<string, IncomeStatementLine>) => [...map.values()].filter(l => l.amount).sort((a, b) => b.amount - a.amount);
  const income = lines(buckets.income), expenses = lines(buckets.expenses), taxes = lines(buckets.taxes);
  const totalIncome = sumMoney(income.map(l => l.amount)), totalTaxes = sumMoney(taxes.map(l => l.amount));
  const totalExpenses = sumMoney(expenses.map(l => l.amount));
  const operatingNet = sumMoney([totalIncome, -totalExpenses]), netAfterTax = sumMoney([operatingNet, -totalTaxes]);
  const totals = { totalIncome, totalTaxes, totalExpenses, operatingNet, netAfterTax,
    totalIncomeLabel: money(totalIncome), totalTaxesLabel: money(totalTaxes), totalExpensesLabel: money(totalExpenses),
    operatingNetLabel: money(operatingNet, { signed: true }), netAfterTaxLabel: money(netAfterTax, { signed: true }) };
  const groups = new Map<string, number>();
  for (const e of expenses) groups.set(e.groupName!, sumMoney([groups.get(e.groupName!) ?? 0, e.amount]));
  const expenseGroups = [...groups].map(([name, amount]) => ({ name, amount, amountLabel: money(amount) }))
    .sort((a, b) => b.amount - a.amount);
  let ytdIncome = 0, ytdTaxes = 0;
  const months = month ? undefined : Array.from({ length: 12 }, (_, i) => {
    const part = localIncome(included, year, i + 1).totals;
    ytdIncome = sumMoney([ytdIncome, part.totalIncome]);
    ytdTaxes = sumMoney([ytdTaxes, part.totalTaxes]);
    return { month: i + 1, label: new Date(year, i, 1).toLocaleString("en-US", { month: "short" }),
      ...part, ytdIncome, ytdTaxes, ytdIncomeLabel: money(ytdIncome), ytdTaxesLabel: money(ytdTaxes) };
  });
  return { period: { kind: month ? "month" : "ytd", from, to, label: from.slice(0, month ? 7 : 4) },
    income, expenses, taxes, expenseGroups, totals, months };
}

export function localPlan(plan: PlanSummaryPayload, summary: MonthSpendSummary) {
  plan.goals = plan.goals.filter(goal => goal.isActive);
  const amounts = new Map(summary.categories.map(c => [c.categoryId, c.amount]));
  for (const c of summary.categories) {
    if (c.categoryId && !plan.envelopes.some(e => e.categoryId === c.categoryId)) {
      plan.envelopes.push({ categoryId: c.categoryId, label: c.name, groupName: c.groupName, cashPlan: 0, cashPlanLabel: money(0),
        cashActual: 0, cashActualLabel: "", remaining: 0, remainingLabel: "" });
    }
  }
  for (const e of plan.envelopes) {
    e.cashActual = amounts.get(e.categoryId) ?? 0;
    e.remaining = sumMoney([e.cashPlan, -e.cashActual]);
    e.cashActualLabel = money(e.cashActual);
    e.remainingLabel = money(e.remaining);
  }
  const totals = plan.envelopeTotals;
  totals.actual = summary.totalSpent;
  totals.actualLabel = summary.totalSpentLabel;
  totals.goalsSetAside = sumMoney(plan.goals.map(g => Math.max(0, Math.min(g.monthlySetAside, g.targetAmount - g.fundedAmount))));
  totals.goalsSetAsideLabel = money(totals.goalsSetAside);
  totals.reserved = sumMoney([totals.planned, totals.goalsSetAside]);
  totals.reservedLabel = money(totals.reserved);
  return plan;
}

// The API returns a prefix of upcoming items, but totals cover the full
// window. Adjust those totals by delta instead of summing a truncated list.
export function updateBillReminder(plan: PlanSummaryPayload, before: FinanceBill | undefined, bill: FinanceBill) {
  const key = `bill-${bill.id}`;
  const old = plan.upcoming.find(item => item.id === key);
  if (before?.isActive && before.nextDate && !old && plan.upcoming.length < 24 &&
    Date.parse(before.nextDate) >= Date.parse(new Date().toISOString().slice(0, 10))) {
    // The server deduplicated this bill against a health reminder.
    return;
  }
  const now = new Date();
  const previous = summarizeUpcoming(before?.isActive ? [{ date: before.nextDate, amount: before.amount }] : [], now);
  const added = summarizeUpcoming(bill.isActive && bill.nextDate ? [{
    id: key, kind: "bill", title: bill.name, detail: bill.category.name, date: bill.nextDate,
    dateLabel: bill.nextDateLabel, amount: bill.amount, amountLabel: bill.amountLabel, href: "/finances?tab=plan",
  }] : [], now);
  for (const summary of plan.confirmedUpcoming ? [plan, plan.confirmedUpcoming] : [plan]) {
    for (const window of ["upcomingNext30Days", "upcomingNext90Days"] as const) {
      const total = summary[window];
      total.count += added[window].count - previous[window].count;
      total.total = sumMoney([total.total, added[window].total, -previous[window].total]);
      total.totalLabel = money(total.total) + (total.totalLabel.match(/ \+ \d+ unpriced$/)?.[0] ?? "");
    }
    summary.upcoming = summarizeUpcoming([...summary.upcoming.filter(item => item.id !== key), ...added.upcoming], now).upcoming;
  }
}
