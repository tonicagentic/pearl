import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test, type TestContext } from "node:test";
import {
  budgetChangeSchema, buildBudgetSummary, saveBudgetChange, setAutomaticTarget,
} from "../lib/finance/budget.ts";
import { budgetSections, budgetTransactionsQuery } from "../lib/finance/budget-contract.ts";
import { upsertBudgetLineCashPlan } from "../lib/finance/plan-summary.ts";
import { prisma } from "../lib/finance/prisma.ts";
import { spendWhere } from "../lib/finance/report-policy.ts";

const period = { year: 2025, month: 1 };
const categories = ["cafe", "food", "books"].map(id => ({
  id, name: id, isArchived: false, group: { name: "Daily" },
}));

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
