import assert from "node:assert/strict";
import { test } from "node:test";
import { withUserDb } from "../lib/finance/db/index.ts";
import { prisma } from "../lib/finance/prisma.ts";
import { formatReportMoney, postedRunningBalances, reportMonth, sumMoney } from "../lib/finance/report-policy.ts";
import { incomeMonthsForYear, incomeStatement, periodBounds } from "../lib/finance/reports.ts";
import { listTransactions } from "../lib/finance/transactions.ts";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

test("finance query parity on private Postgres", { skip: process.env.PEARL_TEST_FINANCE_PG !== "1" }, async t => {
  const owner = await startFinancePostgres(t);
  await owner.query(`
    insert into finance.entities (id,user_id,name,slug,tax_class) values
      ('me','alice','Personal','me','individual'), ('work','alice','Work','work','disregarded'),
      ('other','bob','Personal','me','individual');
    insert into finance.accounts (id,user_id,entity_id,name,type,balance,currency,is_active) values
      ('bank','alice','me','Bank','bank',211.01,'USD',true),
      ('credit','alice','me','Card','credit',200.02,'USD',false),
      ('loan','alice','work','Loan','loan',202.03,'USD',true),
      ('canada','alice','me','Canadian','bank',120,'CAD',true),
      ('other','bob','other','Bank','bank',100,'USD',true);
    insert into finance.category_groups (id,user_id,name,slug,kind) values
      ('daily','alice','Daily','daily','lifestyle'), ('taxes','alice','Tax','taxes','cash_only');
    insert into finance.categories (id,user_id,group_id,name,slug,is_archived) values
      ('food','alice','daily','Food','food',true), ('tax','alice','taxes','Tax','tax',false),
      ('inbox','alice','daily','Inbox','uncategorized',false),
      ('transfer','alice','daily','Transfer','transfers',false),
      ('payment','alice','daily','Payment','credit-card-payments',false);
    insert into finance.transactions (id,user_id,account_id,entity_id,date,amount,type,category_id,pending,memo)
    select a.id||x.suffix,a.user_id,a.id,a.entity_id,x.day::timestamp,x.amount,x.kind,x.category,x.pending,x.memo
    from finance.accounts a cross join (values
      ('-a','2023-12-31',-3.21,'expense','food',false,'match'),
      ('-b','2024-01-01',-9.01,'expense','food',false,'match'),
      ('-c','2024-02-29',-2.03,'expense','food',false,'match'),
      ('-d','2024-02-29',20.10,'income','inbox',false,'hidden'),
      ('-e','2024-02-29',2.04,'income','food',false,'match'),
      ('-f','2024-02-29',-500,'expense','food',true,'hidden'),
      ('-g','2024-02-29',-14.92,'expense','food',true,'match'),
      ('-h','2024-02-29',-2.17,'transfer',null,false,'hidden'),
      ('-i','2024-02-29',-1.11,'expense','food',false,'match'),
      ('-j','2024-02-29',4.56,'refund','food',false,'hidden'),
      ('-k','2024-03-01',-7.15,'tax_payment',null,false,'hidden'),
      ('-l','2024-03-01',-8.24,'expense','tax',false,'hidden'),
      ('-m','2024-03-01',-500,'expense','transfer',false,'hidden'),
      ('-n','2024-03-01',-500,'expense','payment',false,'hidden'),
      ('-o','2024-12-31 23:59:59.999',3.19,'income',null,false,'hidden'),
      ('-p','2025-01-01',5.23,'income',null,false,'hidden')
    ) x(suffix,day,amount,kind,category,pending,memo) where a.user_id='alice';
    insert into finance.transactions (id,user_id,account_id,entity_id,date,amount,type,transfer_pair_id,counterparty_account_id) values
      ('pair','alice','bank','me','2024-02-01',100,'income','pair',null),
      ('soft','alice','bank','me','2024-02-01',100,'income',null,'credit'),
      ('other','bob','other','other','2024-02-01',101,'income',null,null);
  `);

  await t.test("page balances include hidden posts, skip holds and reverse both kinds of debt", async () => {
    await withUserDb("alice", async () => {
      for (const accountId of ["bank", "credit", "loan"]) {
        const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
        const ledger = await prisma.transaction.findMany({
          where: { accountId }, orderBy: [{ date: "desc" }, { id: "desc" }],
        });
        const expected = postedRunningBalances(account, ledger);
        for (const filters of [
          {},
          { q: "MATCH", categoryId: "food", from: new Date("2024-01-01"), to: new Date("2024-03-01") },
          { spendOnly: true, categoryIds: ["food"] },
        ]) {
          const seen: string[] = [];
          let cursor: string | undefined;
          do {
            const page = await listTransactions({ ...filters, accountId, limit: 2, cursor });
            for (const row of page.items) {
              assert.equal(row.balanceAfter, expected.get(row.id), row.id);
              assert.ok(!seen.includes(row.id));
              seen.push(row.id);
            }
            cursor = page.nextCursor ?? undefined;
          } while (cursor);
          const suffixes = filters.q ? "igecb" : filters.spendOnly ? "jiecba" : null;
          assert.deepEqual(seen, suffixes ? [...suffixes].map(s => `${accountId}-${s}`) : ledger.map(r => r.id));
        }
      }
      assert.ok((await listTransactions()).items.every(row => row.balanceAfter === 0));
      assert.deepEqual((await listTransactions({ accountId: "other" })).items, []);
    });
  });

  await t.test("monthly buckets, labels and YTD match individual cash statements through the UTC cutoff", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2025-01-01T20:00:00Z") });
    await owner.query(`insert into finance.transactions (id,user_id,account_id,entity_id,date,amount,type)
      values ('tomorrow','alice','bank','me','2025-01-02',999,'income')`);
    await withUserDb("alice", async () => {
      for (const [year, entityId, accountId] of [
        [2024], [2024, "me"], [2024, "me", "credit"], [2024, "work", "credit"],
        [2024, undefined, "canada"], [2025],
      ] as const) {
        const { to: cutoff } = periodBounds({ kind: "ytd", year });
        const months = await incomeMonthsForYear(year, entityId, accountId);
        assert.equal(months.length, 12);
        let ytdIncome = 0;
        let ytdTaxes = 0;
        for (let month = 1; month <= 12; month++) {
          const { start, end } = reportMonth(year, month);
          const { totalIncome, totalTaxes, operatingNet, netAfterTax } = await incomeStatement({
            from: start, to: end < cutoff ? end : cutoff, entityId, accountId,
          });
          ytdIncome = sumMoney([ytdIncome, totalIncome]);
          ytdTaxes = sumMoney([ytdTaxes, totalTaxes]);
          assert.deepEqual(months[month - 1], {
            month, label: start.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
            totalIncome, totalTaxes, operatingNet, netAfterTax, ytdIncome, ytdTaxes,
            totalIncomeLabel: formatReportMoney(totalIncome), totalTaxesLabel: formatReportMoney(totalTaxes),
            operatingNetLabel: formatReportMoney(operatingNet, { signed: true }),
            netAfterTaxLabel: formatReportMoney(netAfterTax, { signed: true }),
            ytdIncomeLabel: formatReportMoney(ytdIncome), ytdTaxesLabel: formatReportMoney(ytdTaxes),
          });
        }
        if (year === 2025) assert.equal(ytdIncome, 15.69);
      }
    });
    assert.equal((await withUserDb("bob", () => incomeMonthsForYear(2024)))[11]!.ytdIncome, 101);
  });
});
