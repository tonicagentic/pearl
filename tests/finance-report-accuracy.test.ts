import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { founder } from "./fixtures/finance-founder.ts";
import { buildBudgetSummary } from "../lib/finance/budget.ts";
import { budgetTransactionsQuery } from "../lib/finance/budget-contract.ts";
import { computeMonthLifestyle } from "../lib/finance/lifestyle.ts";
import { incomeStatement } from "../lib/finance/reports.ts";
import { planActuals } from "../lib/finance/plan-summary.ts";
import { prisma } from "../lib/finance/prisma.ts";
import { computeMonthSpendSummary } from "../lib/finance/spend-summary.ts";
import { listTransactions } from "../lib/finance/transactions.ts";
import { summarizeUpcoming } from "../lib/finance/upcoming-summary.ts";
import {
  formatReportMoney,
  parseDollarInput,
  postedRunningBalances,
  reportMonth,
  sumMoney,
  validBillDate,
} from "../lib/finance/report-policy.ts";
import { advanceBillNextDate, runBillMatchPass } from "../lib/finance/bill-match.ts";
import { txnTypeForCategoryMeta } from "../lib/finance/txn-type-for-category.ts";
import { isSettledForAutoClear } from "../lib/finance/reconcile-clear.ts";

const group = { id: "food", slug: "food", name: "Food", kind: "lifestyle" };
const cafe = { id: "cafe", name: "Cafe", slug: "cafe", group, isArchived: true };
const card = { id: "card", type: "credit", isActive: false, currency: "USD", balance: 61 };
const january = founder.january.map(([accountId, day, amount, memo, type], i) => ({
  id: String(i),
  accountId,
  account: accountId === "card" ? card : { id: accountId, currency: "USD", isActive: true },
  entityId: accountId === "studio" ? "llc" : "me",
  date: new Date(day),
  amount: amount / 100,
  memo,
  type: type === "pending" ? "expense" : type === "refund" ? "income" : type,
  category: accountId === "card" ? cafe : null,
  categoryId: accountId === "card" ? cafe.id : null,
  transferPairId: null,
  counterpartyAccountId: null,
  pending: type === "pending",
  billId: memo === "Cafe" ? "old" : null,
}));
const purchase = january[6]!;
const ledger = [
  ...january,
  { ...purchase, id: "foreign", account: { ...card, currency: "CAD" } },
  { ...purchase, id: "paired", transferPairId: "pair" },
  { ...purchase, id: "soft", counterpartyAccountId: "personal" },
  { ...purchase, id: "next", date: new Date("2026-02-01") },
  { ...purchase, id: "payment", category: { ...cafe, slug: "credit-card-payments" } },
];

// Evaluate the predicates actually sent to the database, including before pagination.
function matches(value: any, where: any): boolean {
  if (where === undefined) return true;
  if (where instanceof Date) return value?.getTime() === where.getTime();
  if (where === null || typeof where !== "object") return where === value;
  return Object.entries(where).every(([key, arg]: [string, any]) => {
    switch (key) {
      case "OR": return arg.some((w: unknown) => matches(value, w));
      case "AND": return arg.every((w: unknown) => matches(value, w));
      case "NOT": case "isNot": case "not": return !matches(value, arg);
      case "in": return arg.includes(value);
      case "notIn": return !arg.includes(value);
      case "gte": return value >= arg;
      case "lte": return value <= arg;
      case "lt": return value < arg;
      default: return matches(value?.[key], arg);
    }
  });
}

function stubLedger(t: TestContext, rows = ledger) {
  t.mock.method(prisma.transaction, "groupBy", async ({ by, where }) => {
    const grouped = new Map();
    for (const row of rows.filter((r) => matches(r, where))) {
      const keys = Object.fromEntries(by.map((field: keyof typeof row) => [field, row[field]]));
      const id = JSON.stringify(keys);
      const total = sumMoney([grouped.get(id)?._sum.amount ?? 0, row.amount]);
      grouped.set(id, { ...keys, _sum: { amount: total } });
    }
    return [...grouped.values()];
  });
  t.mock.method(prisma.transaction, "findMany", async ({ where, take }) =>
    rows.filter((r) => matches(r, where)).reverse().slice(0, take));
  t.mock.method(prisma.account, "findUnique", async () => card);
  t.mock.method(prisma.category, "findMany", async () => [cafe]);
  t.mock.method(prisma.categoryGroup, "findMany", async () => [{ ...group, categories: [cafe] }]);
  t.mock.method(prisma.budget, "findUnique", async () => ({ lines: [{ categoryId: cafe.id, cashPlan: 20 }] }));
  t.mock.method(prisma.bill, "findMany", async () =>
    [
      { id: "old", amount: 8, cadence: "monthly", isActive: false },
      { id: "once", amount: 90, cadence: "one_time", isActive: true },
      { id: "annual", amount: 125, cadence: "annual", isActive: true },
    ].map((bill) => ({ ...bill, name: bill.id, category: cafe, categoryId: cafe.id })));
}

test("Budget matches Spend and the exact all-account category register", async (t) => {
  stubLedger(t);
  const spend = await computeMonthSpendSummary(2026, 1);
  const budget = await buildBudgetSummary({ year: 2026, month: 1 });
  assert.equal(budget.planned, 20);
  assert.equal(budget.actual, spend.totalSpent);
  assert.equal(budget.remaining, 9);
  assert.equal(budget.inboxSpent, spend.inboxSpent);
  assert.equal(budget.rows[0].archived, true);
  const query = new URLSearchParams(budgetTransactionsQuery(budget, { categoryId: cafe.id }));
  assert.deepEqual(Object.fromEntries(query), {
    from: "2026-01-01", to: "2026-02-01", year: "2026", month: "1", categoryId: cafe.id, spendOnly: "1",
  });
  const drilldown = await listTransactions({
    from: new Date(query.get("from")!), to: new Date(query.get("to")!),
    categoryId: query.get("categoryId")!, spendOnly: query.get("spendOnly") === "1",
  });
  assert.equal(sumMoney(drilldown.items.map(r => -r.amount)), budget.rows[0].actual);
});

test("posted January totals agree across Spend, Income, Plan, bills and a paginated drilldown", async (t) => {
  stubLedger(t);
  const { start: from, end: to } = reportMonth(2026, 1);
  const spend = await computeMonthSpendSummary(2026, 1);
  const pnl = await incomeStatement({ from, to });
  const lifestyle = await computeMonthLifestyle(2026, 1);
  const plan = planActuals(lifestyle, [
    { targetAmount: 100, fundedAmount: 95.01, monthlySetAside: 50 },
    { targetAmount: 100, fundedAmount: 100, monthlySetAside: 10 },
  ]);
  assert.equal(pnl.totalIncome, 6000);
  assert.equal(pnl.totalTaxes, 350);
  assert.equal(pnl.netAfterTax, 5639);
  assert.equal(lifestyle.incomeCash, 6000);
  assert.equal(lifestyle.taxCash, 350);
  assert.equal(plan.envelopeTotals.goalsSetAside, 4.99);
  assert.equal(plan.envelopeTotals.reserved, 24.99);
  assert.equal(spend.billsMonthlyBurn, 10.42);
  for (const actual of [spend.totalSpent, spend.billsMonthPaid, pnl.totalExpenses,
    lifestyle.lifestyleCost, plan.envelopeTotals.actual, spend.groups[0].amount]) {
    assert.equal(actual, 11);
  }
  // This mock covers category pagination. Account-scoped windows run against
  // real Postgres in finance-query-parity.test.ts.
  const filters = { from, to, categoryId: cafe.id, spendOnly: true, limit: 2 };
  const page = await listTransactions(filters);
  const next = await listTransactions({ ...filters, cursor: page.nextCursor! });
  assert.deepEqual([...page.items, ...next.items].map((r) => r.amount), [5, -8, -8]);
  assert.equal(next.hasMore, false);
  assert.ok((await listTransactions({ from, to })).items.some((r) => r.pending));
  assert.equal((await listTransactions({ categoryIds: [] })).items.length, 0);
  assert.equal((await computeMonthSpendSummary(2026, 1, undefined, "llc")).totalSpent, 0);
  assert.equal((await computeMonthLifestyle(2026, 1, { entityId: "llc" })).lifestyleCost, 0);
  assert.equal((await incomeStatement({ from, to, entityId: "me" })).totalIncome, 0);
});

test("refund-only categories remain negative; Inbox expense excludes deposits", async (t) => {
  stubLedger(t, [
    { ...purchase, amount: 0.12, type: "income" },
    { ...purchase, amount: 1, type: "expense" },
    { ...purchase, categoryId: null, category: null, billId: null },
    { ...purchase, categoryId: null, category: null, amount: 100, type: "income", billId: null },
  ]);
  const spend = await computeMonthSpendSummary(2026, 1);
  const lifestyle = await computeMonthLifestyle(2026, 1);
  assert.equal(spend.totalSpent, -1.12);
  assert.equal(spend.totalSpentLabel, "-$1.12");
  assert.equal(spend.billsMonthPaid, -1.12);
  assert.equal(spend.inboxSpent, 8);
  const budget = await buildBudgetSummary({ year: 2026, month: 1 });
  assert.equal(budget.actual, -1.12);
  assert.equal(budget.remaining, 21.12);
  assert.equal(budget.inboxSpent, 8);
  assert.equal(lifestyle.incomeCash, 100);
  assert.equal(planActuals(lifestyle, []).envelopeTotals.actual, -1.12);
  const inbox = await listTransactions({ spendOnly: true, inboxOnly: true });
  assert.deepEqual(inbox.items.map((r) => r.amount), [-8]);
});

test("posted balances walk back from credit owed; pending holds have no effect", () => {
  const rows = january.filter((t) => t.accountId === "card").reverse();
  assert.deepEqual([...postedRunningBalances(card, rows).values()], [61, 61, 66, 58, 50]);
  assert.deepEqual([...postedRunningBalances({ type: "bank", balance: 89 }, rows).values()],
    [89, 89, 84, 92, 100]);
});

test("taxable investments and taxi fares are not tax payments; settlement uses UTC calendar days", () => {
  assert.equal(txnTypeForCategoryMeta({ categorySlug: "taxable-brokerage", groupSlug: "savings-investments", groupKind: "cash_only" }), null);
  assert.equal(txnTypeForCategoryMeta({ categorySlug: "taxi", groupSlug: "travel", groupKind: "lifestyle" }), "expense");
  assert.equal(txnTypeForCategoryMeta({ categorySlug: "federal-estimates", groupSlug: "taxes", groupKind: "cash_only" }), "tax_payment");
  assert.equal(isSettledForAutoClear(new Date("2026-03-08T23:00Z"), new Date("2026-03-10T00:00Z")), true);
  assert.equal(isSettledForAutoClear(new Date("2026-03-09T00:00Z"), new Date("2026-03-10T23:59Z")), false);
});

test("both windows count the full set before slicing; undated is never due", () => {
  const items = Array.from({ length: 37 }, () => ({ date: "2026-01-31T23:59:59Z", amount: 0.1 }));
  const summary = summarizeUpcoming([
    { date: "2026-04-01T23:59:59Z", amount: 1 },
    { date: "2026-04-02", amount: 1000 },
    { date: null, amount: 1000 },
    { date: "2025-12-31", amount: 1000 },
    { date: "2026-02-02", amount: null },
    ...items,
  ], new Date("2026-01-01T11:00Z"));
  assert.equal(summary.upcoming.length, 24);
  assert.equal(summary.upcomingNext30Days.count, 37);
  assert.equal(summary.upcomingNext30Days.total, 3.7);
  assert.equal(summary.upcomingNext90Days.count, 39);
  assert.equal(summary.upcomingNext90Days.total, 4.7);
  assert.match(summary.upcomingNext90Days.totalLabel, /1 unpriced/);
});

test("undated and ambiguous bills are not auto-linked", async (t) => {
  const bill = { id: "a", amount: 8, categoryId: "cafe", nextDate: null };
  t.mock.method(prisma.category, "findUnique", async () => null);
  t.mock.method(prisma.transaction, "findMany", async ({ where }) =>
    where.billId === null ? [{ ...purchase, date: new Date() }] : []);
  t.mock.method(prisma.bill, "findMany", async () => [bill]);
  assert.equal((await runBillMatchPass()).matchedCount, 0);
  t.mock.method(prisma.bill, "findMany", async () =>
    ["a", "b"].map((id) => ({ ...bill, id, nextDate: new Date() })));
  assert.equal((await runBillMatchPass()).matchedCount, 0);
});

test("a failed bill query is never reported as zero bills", async (t) => {
  stubLedger(t);
  t.mock.method(prisma.bill, "findMany", async () => {
    throw new Error("Synthetic bill query failure");
  });
  await assert.rejects(computeMonthSpendSummary(2026, 1), /Synthetic bill query failure/);
});

test("currency inputs preserve cents and reject unsafe values and rollover dates", () => {
  assert.equal(formatReportMoney(120.01), "$120.01");
  assert.equal(formatReportMoney(Number.NaN), "—");
  assert.equal(parseDollarInput("1,250.40"), 1250.4);
  assert.equal(parseDollarInput("0"), 0);
  for (const raw of ["", " ", "12,00", "1e4", "NaN", "-3", "3.141", "1e500"]) {
    assert.equal(parseDollarInput(raw), null);
  }
  assert.equal(validBillDate("2026-02-29"), false);
  assert.equal(validBillDate("2028-02-29"), true);
  assert.equal(advanceBillNextDate(new Date("2026-01-31"), "monthly").toISOString(), "2026-02-28T00:00:00.000Z");
  assert.equal(advanceBillNextDate(new Date("2026-01-31"), "quarterly").toISOString(), "2026-04-30T00:00:00.000Z");
  assert.equal(reportMonth(2026, 12).end.toISOString(), "2027-01-01T00:00:00.000Z");
});
