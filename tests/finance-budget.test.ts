import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test, type TestContext } from "node:test";
import {
  budgetChangeSchema, buildBudgetSummary, saveBudgetChange, setAutomaticTarget,
} from "../lib/finance/budget.ts";
import { buildBudgetCashFlow, calculateBudgetCashFlow } from "../lib/finance/budget-cash-flow.ts";
import { budgetSections, budgetTransactionsQuery, type BudgetForecast, type BudgetTaxReserve } from "../lib/finance/budget-contract.ts";
import { schema, withUserDb } from "../lib/finance/db/index.ts";
import { createMoneyGoal, patchMoneyGoal } from "../lib/finance/money-goals.ts";
import { upsertBudgetLineCashPlan } from "../lib/finance/plan-summary.ts";
import { prisma } from "../lib/finance/prisma.ts";
import { reportMonth, spendWhere } from "../lib/finance/report-policy.ts";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

const period = { year: 2025, month: 1 };
const categories = ["cafe", "food", "books"].map(id => ({
  id, name: id, isArchived: false, group: { name: "Daily" },
}));
const forecast: BudgetForecast = { revision: 1, manualReserve: 0, sources: [
  { name: "Pay", expectedMonthly: 400, taxCharacter: "w2", taxableMonthly: 500,
    federalWithholding: 80, stateWithholding: 20, localWithholding: null },
] };

function fixture(t: TestContext) {
  const writes: unknown[] = [];
  t.mock.method(prisma.category, "findMany", async ({ where }) => {
    assert.equal(where.group.kind, "lifestyle");
    assert.deepEqual(where.group.slug, { not: "taxes" });
    assert.deepEqual(where.slug.notIn, ["transfers", "credit-card-payments", "uncategorized"]);
    return where.id ? categories.filter(c => where.id.in.includes(c.id)) : categories;
  });
  t.mock.method(prisma.budget, "findUnique", async ({ where }) => {
    assert.deepEqual(where.year_month, period);
    return { id: "jan", lines: [{ categoryId: "food", cashPlan: 60, reviewed: true }] };
  });
  t.mock.method(prisma.budget, "upsert", async ({ where }) => {
    assert.deepEqual(where.year_month, period);
    return { id: "jan" };
  });
  t.mock.method(prisma.budgetLine, "upsert", async ({ create }) => { writes.push(create); });
  t.mock.method(prisma.transaction, "groupBy", async ({ where: { date, ...where } }) => {
    if (date.gte.getUTCFullYear() === 2025) return [];
    assert.deepEqual(where, { OR: [spendWhere(), spendWhere(true)] });
    const month = date.gte.toISOString().slice(0, 7);
    const amount = new Map([["2024-12", -20.12], ["2024-11", -8.74], ["2024-10", -91]]).get(month);
    assert.ok(amount);
    return [
      { categoryId: "cafe", _sum: { amount } },
      { categoryId: "food", _sum: { amount: -25 } },
      { categoryId: "inbox", _sum: { amount: -33 } },
      ...(month === "2024-12" ? [{ categoryId: "books", _sum: { amount: -12 } }] : []),
    ];
  });
  return writes;
}

test("selected month uses its previous three months, previews without writing and applies only selected targets", async t => {
  const writes = fixture(t);
  const summary = await buildBudgetSummary(period);
  assert.equal(summary.remaining, 60);
  assert.deepEqual(budgetSections(summary).unused.map(r => r.categoryId), ["cafe", "books"]);
  assert.deepEqual(summary.suggestions, [
    { categoryId: "cafe", previousCashPlan: 0, cashPlan: 20.12 },
    { categoryId: "food", previousCashPlan: 60, cashPlan: 25 },
  ]);
  assert.deepEqual(writes, []);
  await saveBudgetChange({ ...period, action: "apply_median_budget", selected: [summary.suggestions[0]!] });
  assert.deepEqual(writes, [{ budgetId: "jan", categoryId: "cafe", cashPlan: 20.12, reviewed: true }]);
});

test("manual targets allow no activity or explicit zero, reject unknown categories and stale median batches", async t => {
  const writes = fixture(t);
  const manual = { ...period, categoryId: "books", cashPlan: 0 };
  await upsertBudgetLineCashPlan(manual);
  await assert.rejects(upsertBudgetLineCashPlan({ ...manual, categoryId: "other-user" }), /active spending category/);
  await assert.rejects(saveBudgetChange({ ...period, action: "apply_median_budget", selected: [
    { categoryId: "cafe", previousCashPlan: 0, cashPlan: 20.12 },
    { categoryId: "food", previousCashPlan: 50, cashPlan: 25 },
  ] }), /changed/);
  assert.deepEqual(writes, [{ budgetId: "jan", categoryId: "books", cashPlan: 0, reviewed: true }]);
});

test("invalid months, imprecise amounts, account scopes and blind median applies are not accepted", () => {
  const base = { ...period, action: "set_target", categoryId: "books", cashPlan: 11.82 };
  assert.ok(budgetChangeSchema.safeParse(base).success);
  for (const patch of [
    { year: 2101 }, { month: 0 }, { month: 1.2 }, { categoryId: " " }, { accountId: "acct" },
    { cashPlan: "12" }, { cashPlan: -1 }, { cashPlan: 0.001 }, { cashPlan: 1e12 },
  ]) assert.equal(budgetChangeSchema.safeParse({ ...base, ...patch }).success, false);
  assert.equal(budgetChangeSchema.safeParse({ ...period, action: "apply_median_budget", selected: [] }).success, false);
  const inbox = new URLSearchParams(budgetTransactionsQuery({ year: 2024, month: 12 }, { inboxOnly: "1" }));
  assert.equal(inbox.get("to"), "2025-01-01");
  assert.equal(inbox.get("spendOnly"), "1");
  assert.equal(inbox.get("inboxOnly"), "1");
});

test("high-confidence coaching cannot replace a manual zero, including concurrent review", async t => {
  const hooks = registerHooks({
    resolve: (name, context, next) => next(name === "next/cache" ? "next/cache.js" : name, context),
  });
  t.after(() => hooks.deregister());
  const { upsertBudgetPlanWithConfidence } = await import("../lib/finance/agent-coach.ts");
  t.mock.method(prisma.category, "findUnique", async () => categories[0]);
  t.mock.method(prisma.budget, "upsert", async () => ({ id: "jan" }));
  t.mock.method(prisma.budgetLine, "findUnique", async () => ({ cashPlan: 0, reviewed: true }));
  t.mock.method(prisma.agentInsight, "create", async ({ data }) => {
    assert.equal(data.status, "proposed");
    return { id: "suggestion" };
  });
  const result = await upsertBudgetPlanWithConfidence({
    ...period, categoryId: "cafe", cashPlan: 20, confidence: 1, reason: "test",
  });
  assert.ok(result.ok && !result.applied);
  t.mock.method(prisma.budgetLine, "createMany", async ({ data, skipDuplicates }) => {
    assert.equal(data[0].reviewed, false);
    assert.equal(skipDuplicates, true);
    return { count: 0 };
  });
  t.mock.method(prisma.budgetLine, "updateMany", async ({ where }) => {
    assert.deepEqual(where, { budgetId: "jan", categoryId: "cafe", reviewed: false });
    return { count: 0 };
  });
  assert.equal(await setAutomaticTarget("jan", "cafe", 20), false);
});

test("authenticated budget API scopes reads and saves, rejects blind legacy applies", async t => {
  const hooks = registerHooks({
    resolve(name, context, next) {
      const source = name === "@/lib/finance/session"
        ? `export const requirePearlSession = async req => req.headers.has("authorization")
            ? {user:{id:"budget-user"}} : new Response(null,{status:401});
           export const isPearlSession = session => !!session.user`
        : name === "@/lib/finance/db"
          ? `export const withUserDb = async (id, fn) => {
              if (id !== "budget-user") throw Error("wrong scope");
              return fn();
            }` : null;
      return source ? { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(source)}` } : next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const { GET, POST } = await import("../app/api/v1/finances/budget/route.ts");
  const { POST: legacy } = await import("../app/api/v1/finances/plan-summary/route.ts");
  const writes = fixture(t);
  const url = "https://test.local/api/v1/finances/budget?year=2025&month=1";
  const headers = { authorization: "test" };
  const post = (body: object) => new Request(url, { headers, method: "POST", body: JSON.stringify(body) });
  assert.equal((await GET(new Request(url))).status, 401);
  assert.equal((await GET(new Request(url + "3", { headers }))).status, 400);
  const archived = await GET(new Request(`${url}&cashFlow=1`, { headers }));
  assert.equal(archived.status, 200);
  assert.equal((await archived.json()).cashFlow.historical, true);
  const response = await GET(new Request(url, { headers }));
  assert.equal(response.status, 200);
  const { suggestions } = await response.json();
  const action = { ...period, action: "apply_median_budget" };
  assert.equal((await legacy(post(action))).status, 400);
  assert.equal((await POST(post(action))).status, 400);
  assert.deepEqual(writes, []);
  assert.equal((await POST(post({ ...action, selected: [suggestions[0]] }))).status, 200);
  assert.deepEqual(writes, [{ budgetId: "jan", categoryId: "cafe", cashPlan: 20.12, reviewed: true }]);
});

test("monthly cash separates paid bills, remaining savings, category limits and shortfall", () => {
  const bounds = reportMonth(2026, 3);
  const tax: BudgetTaxReserve = { status: "unavailable", monthlyEstimate: null, applied: 0,
    year: 2026, filingStatus: null, residentState: null, residentLocality: null, notes: [] };
  const date = (day: string) => new Date(`2026-${day}T00:00:00Z`);
  const posted = (id: string, day: string, amount: number, patch: object = {}) => ({
    id, date: date(day), amount, categoryId: null, billId: null, type: "expense", memo: null, plaidReviewReason: null, ...patch,
  });
  const data = {
    bounds, tax, forecast,
    bills: [
      { id: "rent", name: "Rent", categoryId: "home", amount: 200, cadence: "monthly", nextDate: date("03-01") },
      { id: "weekly", name: "Weekly", categoryId: "services", amount: 30, cadence: "weekly", nextDate: date("03-05") },
      { id: "repair", name: "Repair", categoryId: "home", amount: 200, cadence: "one_time", nextDate: date("03-15") },
      { id: "water", name: "Water Utility", categoryId: "home", amount: 22, cadence: "monthly", nextDate: date("03-29") },
      { id: "future", name: "Next Month", categoryId: "home", amount: 900, cadence: "one_time", nextDate: date("04-01") },
    ],
    postings: [
      posted("rent-paid", "02-28", -200, { billId: "rent", categoryId: "home" }),
      posted("weekly-paid", "03-05", -30, { billId: "weekly", categoryId: "services" }),
      posted("partial-repair", "03-15", -80, { billId: "repair", categoryId: "home" }),
      posted("water-paid", "03-29", -22, { memo: "Water Utility", categoryId: "home" }),
      posted("inbox", "03-31", -80), posted("prior-year-tax", "03-31", -45, { type: "tax_payment" }),
      posted("refund", "03-31", 7, { type: "refund", categoryId: "services" }),
      posted("next-month", "04-01", -400),
    ],
    goals: [{ categoryId: "home", targetAmount: 1000, fundedAmount: 250, monthlySetAside: 100,
      monthlyFunding: { "2026-02": 200, "2026-03": 50 } }],
    rows: [{ cashPlan: 500, categoryId: "home" }, { cashPlan: 200, categoryId: "services" }],
  };
  const cash = calculateBudgetCashFlow(data);
  assert.equal(cash.postedOutflows, 250);
  assert.equal(cash.outstandingBills, 210);
  assert.equal(cash.remainingSavings, 50);
  assert.equal(cash.leftToSpend, -110);
  assert.equal(cash.remainingCategoryTargets, 315);
  assert.equal(cash.categoryTargetExcess, 315);
  assert.equal(calculateBudgetCashFlow({ ...data, tax: { ...tax, applied: null } }).leftToSpend, null);
  assert.equal(calculateBudgetCashFlow({ ...data, forecast: { ...forecast, sources: [] } }).leftToSpend, null);
  const savings = calculateBudgetCashFlow({
    ...data, bills: [],
    postings: [posted("saving", "03-12", -70, { categoryId: "sinking-funds", category: { group: { slug: "savings-investments" } } })],
    goals: [{ ...data.goals[0]!, categoryId: "sinking-funds" }],
  });
  assert.equal(savings.postedOutflows, 70);
  assert.equal(savings.remainingSavings, 30); // $50 marked funded overlaps the $70 debit.
  assert.equal(savings.leftToSpend, 300);
});

test("forecast validates cash and tax inputs and never rewrites a closed month", async t => {
  const input = { ...period, ...forecast, action: "set_forecast" } as const;
  assert.ok(budgetChangeSchema.safeParse(input).success);
  assert.equal(budgetChangeSchema.safeParse({ ...input, sources: [{ ...forecast.sources[0], expectedMonthly: 401 }] }).success, false);
  assert.equal(budgetChangeSchema.safeParse({ ...input, manualReserve: -1 }).success, false);
  assert.equal(budgetChangeSchema.safeParse({ ...input, year: 2101 }).success, false);
  const writes = fixture(t);
  await assert.rejects(saveBudgetChange(input, new Date("2025-02-01")), /current or future/);
  const summary = await buildBudgetSummary(period);
  const historical = await buildBudgetCashFlow(summary, new Date("2025-02-01"));
  assert.equal(historical.historical, true);
  assert.equal(historical.leftToSpend, null);
  assert.equal(summary.planned, 60);
  assert.deepEqual(writes, []);
});

test("budget forecast persistence and posted filters use month and user scope", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async t => {
  await startFinancePostgres(t);
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const thisMonth = { year, month };
  const { start } = reportMonth(year, month);
  const userId = "budget-fixture";
  await withUserDb(userId, async tx => {
    await tx.insert(schema.financeEntities).values({ id: "entity", userId, slug: "personal", name: "Personal", taxClass: "individual" });
    await tx.insert(schema.financeAccounts).values([
      { id: "bank", userId, entityId: "entity", name: "Bank", type: "bank" },
      { id: "eur", userId, entityId: "entity", name: "EUR", type: "bank", currency: "EUR" },
    ]);
    await tx.insert(schema.financeCategoryGroups).values({ id: "group", userId, name: "Daily", slug: "daily", kind: "lifestyle" });
    await tx.insert(schema.financeCategories).values([
      { id: "food", userId, groupId: "group", name: "Food", slug: "food" },
      { id: "cc", userId, groupId: "group", name: "Card", slug: "credit-card-payments" },
    ]);
    const posting = { userId, entityId: "entity", accountId: "bank", date: start, type: "expense", amount: "-50" };
    await tx.insert(schema.financeTransactions).values([
      { id: "inbox", ...posting },
      { id: "purchase", ...posting, categoryId: "food" },
      { id: "transfer", ...posting, accountId: "bank", counterpartyAccountId: "eur" },
      { id: "creditcard", ...posting, categoryId: "cc" },
      { id: "foreign", ...posting, accountId: "eur" },
      { id: "pending", ...posting, pending: true },
      { id: "income", ...posting, type: "income", amount: "500", categoryId: "food" },
      { id: "refund", ...posting, type: "refund", amount: "5", categoryId: "food" },
    ]);
    const goal = await createMoneyGoal({ name: "Reserve", targetAmount: 1000, fundedAmount: 100, monthlySetAside: 60 });
    await patchMoneyGoal(goal.id, { fundedAmount: 140 });
    await patchMoneyGoal(goal.id, { fundedAmount: 140 }); // retry does not fund twice
    await saveBudgetChange({ ...thisMonth, ...forecast, revision: 0, action: "set_forecast" }, now);
  });
  const read = (period = thisMonth) => withUserDb(userId, async () => buildBudgetCashFlow(await buildBudgetSummary(period), now));
  const cash = await read();
  assert.deepEqual(cash.forecast, forecast);
  assert.equal(cash.postedOutflows, 95);
  assert.equal(cash.remainingSavings, 20);
  assert.equal(cash.leftToSpend, 285);
  await assert.rejects(withUserDb(userId, () => saveBudgetChange({
    ...thisMonth, ...forecast, revision: 0, action: "set_forecast",
  }, now)), /changed/);
  const next = new Date(Date.UTC(year, month, 1));
  assert.equal((await read({ year: next.getUTCFullYear(), month: next.getUTCMonth() + 1 })).forecast, null);
  assert.equal((await withUserDb("another-user", async () => buildBudgetCashFlow(await buildBudgetSummary(thisMonth), now))).forecast, null);
});
