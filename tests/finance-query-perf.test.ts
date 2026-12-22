import assert from "node:assert/strict";
import { test } from "node:test";
import { listAccountsForRegister } from "../lib/finance/accounts.ts";
import { scanBillSeries } from "../lib/finance/bill-detect.ts";
import { buildBudgetSummary } from "../lib/finance/budget.ts";
import { getPool, withUserDb } from "../lib/finance/db/index.ts";
import { buildPlanSummaryPayload } from "../lib/finance/plan-summary.ts";
import { reportMonth } from "../lib/finance/report-policy.ts";
import { incomeMonthsForYear, incomeStatement } from "../lib/finance/reports.ts";
import { computeMonthSpendSummary } from "../lib/finance/spend-summary.ts";
import { listTransactions } from "../lib/finance/transactions.ts";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

// Node 22: PEARL_TEST_FINANCE_PERF=1 node --experimental-transform-types --import ./scripts/register-at-alias.mjs --test tests/finance-query-perf.test.ts
// Measure actual SQL, including Prisma's relation loads, on a private socket only.
// Gate on query/row counts, not machine-dependent timings.
test("finance query budgets on a large ledger", { skip: process.env.PEARL_TEST_FINANCE_PERF !== "1" }, async t => {
  const owner = await startFinancePostgres(t);
  await owner.query(`
    insert into finance.entities (id,user_id,name,slug,tax_class)
      values ('me','bench','Personal','me','individual');
    insert into finance.accounts (id,user_id,entity_id,name,type,balance)
      select id,'bench','me',id,'bank',100.01 from unnest(array['main','other']) id;
    insert into finance.category_groups (id,user_id,name,slug,kind)
      values ('daily','bench','Daily','daily','lifestyle');
    insert into finance.categories (id,user_id,group_id,name,slug)
      select 'cat'||i,'bench','daily','Category '||i,'cat'||i from generate_series(1,40) i;
    insert into finance.transactions (id,user_id,entity_id,account_id,date,amount,type,category_id,pending)
      select 'tx'||lpad(i::text,6,'0'),'bench','me',case when i%3=0 then 'other' else 'main' end,
        date '2022-01-01'+(i-1)%1096,case when i%11=0 then 102.23 else -5.43 end,
        case when i%11=0 then 'income' else 'expense' end,
        case when i%11<>0 then 'cat'||(1+i%40) end,i%17=0
      from generate_series(1,120000) i;
    analyze finance.transactions;
    analyze finance.accounts;
    analyze finance.categories;
    analyze finance.category_groups;
  `);

  type Statement = { text: string; values?: unknown[] };
  const statements: Statement[] = [];
  getPool().on("connect", client => {
    const query = client.query.bind(client);
    client.query = ((config: string | Statement, ...args: unknown[]) => {
      const stmt = typeof config === "string" ? { text: config } : config;
      if (!/^(begin|commit|rollback|set |select set_config)/i.test(stmt.text.trim())) statements.push(stmt);
      return Reflect.apply(query, client, [config, ...args]);
    }) as typeof client.query;
  });

  // EXPLAIN the captured statements under the same RLS role, outside the timed run.
  await owner.query("begin; set local role finance_app; set local app.user_id = 'bench'");
  async function measure(name: string, run: () => Promise<unknown>) {
    await withUserDb("bench", run);
    const times = [];
    for (let i = 0; i < 5; i++) {
      statements.length = 0;
      const start = performance.now();
      await withUserDb("bench", run);
      times.push(performance.now() - start);
    }
    const median = times.sort((a, b) => a - b)[2]!;
    t.diagnostic(`${name}: ${statements.length} queries, ${median.toFixed(2)} ms median`);
    const seen = new Set<string>();
    const transactionRows: number[] = [];
    for (const { text, values } of statements) {
      if (!text.includes("transactions")) continue;
      const shape = text.replace(/"r\d+"/g, "r");
      if (seen.has(shape)) continue;
      seen.add(shape);
      const { rows } = await owner.query(`explain (analyze, buffers, format json) ${text}`, values);
      const plan = rows[0]["QUERY PLAN"][0].Plan;
      transactionRows.push(plan["Actual Rows"]);
      const nodes: string[] = [];
      function describe(node: typeof plan) {
        if (node["Relation Name"] === "transactions" || ["WindowAgg", "Sort", "Incremental Sort"].includes(node["Node Type"])) {
          nodes.push(`${node["Index Name"] ?? node["Node Type"]} (${node["Actual Rows"]} rows, ${node["Rows Removed by Filter"] ?? 0} filtered)`);
        }
        node.Plans?.forEach(describe);
      }
      describe(plan);
      t.diagnostic(`  ${plan["Actual Rows"]} returned, ${plan["Shared Hit Blocks"]} hits, ${plan["Actual Total Time"]} ms: ${nodes.join(", ")}`);
    }
    return { count: statements.length, transactionRows };
  }

  const first = await measure("register", () => listTransactions({ accountId: "main" }));
  const deep = await measure("filtered history", () => listTransactions({
    accountId: "main", categoryId: "cat2", cursor: "2023-07-01T00:00:00.000Z|tx060000",
  }));
  // Conservative reference: omit the old path's label formatting and YTD work.
  await measure("12 statements (without labels)", () => Promise.all(
    Array.from({ length: 12 }, (_, i) => {
      const { start, end } = reportMonth(2023, i + 1);
      return incomeStatement({ from: start, to: end });
    }),
  ));
  const year = await measure("year", () => incomeMonthsForYear(2023));
  await measure("spend", () => computeMonthSpendSummary(2023, 6));
  const budget = await measure("budget", () => buildBudgetSummary({ year: 2023, month: 6 }));
  const review = await measure("reconciliation totals", listAccountsForRegister);
  const bills = await measure("bill scan", () => scanBillSeries({ now: new Date("2024-12-31") }));
  await measure("plan", () => buildPlanSummaryPayload({ year: 2023, month: 6 }));
  await owner.query("rollback");
  for (const page of [first, deep]) {
    assert.ok(page.count <= 5);
    assert.deepEqual(page.transactionRows, [51, 50]);
  }
  assert.ok(year.count > 0 && year.count <= 3);
  assert.equal(year.transactionRows.length, 1);
  assert.deepEqual(review.transactionRows, [2]);
  assert.deepEqual(bills.transactionRows, [5000]);
  assert.ok(budget.count <= 9 && budget.transactionRows.every(n => n <= 40));
});
