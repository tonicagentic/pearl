import { defineTool } from "eve/tools";
import { z } from "zod";
import { getQuickConnectionPrompt } from "@/lib/chat/connection-prompt";

import { getMonthSpendSummary } from "@/lib/finance/spend-summary";
import { currentYearMonth } from "@/lib/finance/money";

import {
  countFinanceAccounts,
  withFinanceUserRead,
} from "../lib/finance-tool-helpers.ts";

/** Month spend rollup from Pearl Finances (Plaid ledger) — read-only. */
export default defineTool({
  deferred: true,
  description:
    "Summarize the user's lifestyle spend for a calendar month from Pearl " +
    "Finances. Posted USD lifestyle spend net of credits, excluding pending, " +
    "transfers, tax and inbox. Report inbox separately. Bill plans are not " +
    "payments. Never infer tax, statement verification or live bank freshness. " +
    "Use list_finance_accounts for feed status and stored balances.",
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
    entityId: z.string().nullish().describe("Optional entity id from list_finance_accounts."),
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
          entityId: input.entityId ?? null,
        });
        return {
          needsConnect: false as const,
          summary: {
            accountId: input.accountId ?? null,
            entityId: input.entityId ?? null,
            scope: "Posted USD lifestyle spend net of credits. Inbox is separate. The end date is exclusive.",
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
            categoriesTruncated: summary.categories.length > 25,
            billScope: "Monthly burn is planned across accounts. Month paid is net posted bill activity in the selected scope.",
            billsMonthlyBurn: summary.billsMonthlyBurn,
            billsMonthlyBurnLabel: summary.billsMonthlyBurnLabel,
            billsMonthPaid: summary.billsMonthPaid,
            billsMonthPaidLabel: summary.billsMonthPaidLabel,
            topBills: summary.bills.slice(0, 12).map((b) => ({
              name: b.name,
              isActive: b.isActive,
              amountLabel: b.amountLabel,
              monthlyExpectedLabel: b.monthlyExpectedLabel,
              monthPaidLabel: b.monthPaidLabel,
              cadence: b.cadence,
              nextDateLabel: b.nextDateLabel,
              categoryName: b.categoryName,
            })),
            billsTruncated: summary.bills.length > 12,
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
        connect: getQuickConnectionPrompt("finances"),
        error: "No finance accounts found. Connect a bank in Settings → Money → Bank feeds (/settings/money/bank-feeds). Do not invent totals.",
      };
    }
    return { status: "ok" as const, ...result.data.summary };
  },
});
