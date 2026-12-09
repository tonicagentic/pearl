import { defineTool } from "eve/tools";
import { z } from "zod";

import { getMonthSpendSummary } from "@/lib/finance/spend-summary";
import { currentYearMonth } from "@/lib/finance/money";

import {
  CONNECT_FINANCES_HINT,
  countFinanceAccounts,
  withFinanceUserRead,
} from "../lib/finance-tool-helpers.ts";

/** Month spend rollup from Pearl Finances (Plaid ledger) — read-only. */
export default defineTool({
  description:
    "Summarize the user's lifestyle spend for a calendar month from Pearl " +
    "Finances (linked banks via Plaid). Returns categorized totals, groups, " +
    "and bills. Use for spend reviews, 'where am I overspending', and Money " +
    "rows in briefs. Never invent figures — if nothing is linked, tell them " +
    "to connect in Finances → Connections.",
  inputSchema: z.object({
    year: z
      .number()
      .int()
      .min(2000)
      .max(2100)
      .nullish()
      .describe("Calendar year; defaults to the current year."),
    month: z
      .number()
      .int()
      .min(1)
      .max(12)
      .nullish()
      .describe("Month 1–12; defaults to the current month."),
    accountId: z
      .string()
      .nullish()
      .describe("Optional finance account id to scope the summary."),
  }),
  async execute(input, ctx) {
    const now = currentYearMonth();
    const year = input.year ?? now.year;
    const month = input.month ?? now.month;

    const result = await withFinanceUserRead(
      ctx.session.auth.current,
      async (userId) => {
        const accounts = await countFinanceAccounts();
        if (accounts === 0) {
          return { needsConnect: true as const };
        }
        const summary = await getMonthSpendSummary({
          userId,
          year,
          month,
          accountId: input.accountId ?? null,
        });
        return {
          needsConnect: false as const,
          summary: {
            year: summary.year,
            month: summary.month,
            label: summary.label,
            from: summary.from,
            to: summary.to,
            totalSpent: summary.totalSpent,
            totalSpentLabel: summary.totalSpentLabel,
            inboxSpent: summary.inboxSpent,
            inboxSpentLabel: summary.inboxSpentLabel,
            groups: summary.groups.map((g) => ({
              name: g.name,
              amount: g.amount,
            })),
            categories: summary.categories.slice(0, 25).map((c) => ({
              name: c.name,
              groupName: c.groupName,
              amount: c.amount,
            })),
            billsMonthlyBurn: summary.billsMonthlyBurn,
            billsMonthlyBurnLabel: summary.billsMonthlyBurnLabel,
            billsMonthPaid: summary.billsMonthPaid,
            billsMonthPaidLabel: summary.billsMonthPaidLabel,
            topBills: summary.bills.slice(0, 12).map((b) => ({
              name: b.name,
              amountLabel: b.amountLabel,
              monthlyExpectedLabel: b.monthlyExpectedLabel,
              cadence: b.cadence,
              nextDateLabel: b.nextDateLabel,
              categoryName: b.categoryName,
            })),
          },
        };
      },
    );

    if (!result.ok) {
      return { status: "error" as const, error: result.error };
    }
    if (result.data.needsConnect) {
      return {
        status: "needs_connect" as const,
        error: CONNECT_FINANCES_HINT,
      };
    }
    return { status: "ok" as const, ...result.data.summary };
  },
});
