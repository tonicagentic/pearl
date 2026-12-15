import { defineTool } from "eve/tools";
import { z } from "zod";
import { getQuickConnectionPrompt } from "@/lib/chat/connection-prompt";

import { buildTransactionsPayload } from "@/lib/finance/api-v1";

import {
  countFinanceAccounts,
  withFinanceUserRead,
} from "../lib/finance-tool-helpers.ts";

/** Search / list Pearl Finances transactions — read-only. */
export default defineTool({
  deferred: true,
  description:
    "Search or list transactions from the stored Pearl Finances ledger. " +
    "Optional memo query, date range, account, and type filters. Use for " +
    "subscription hunts, 'what did I spend at X', and possible tax payment matches. " +
    "Review is not statement reconciliation. Pending rows are not posted. " +
    "A memo, category, date or review flag cannot confirm tax purpose, jurisdiction, " +
    "tax year, paid totals, liability or filing status. Ask for confirmation. " +
    "Check all pages before reporting totals; use get_spend_summary for monthly spend.",
  inputSchema: z.object({
    q: z
      .string()
      .nullish()
      .describe("Memo / description substring to match."),
    from: z
      .string()
      .nullish()
      .describe("Inclusive start date (ISO date or datetime)."),
    to: z
      .string()
      .nullish()
      .describe("Exclusive end date (ISO date or datetime)."),
    accountId: z.string().nullish(),
    entityId: z.string().nullish().describe("Optional entity id from list_finance_accounts."),
    type: z
      .string()
      .nullish()
      .describe("Transaction type filter when known (e.g. expense, income)."),
    inboxOnly: z
      .boolean()
      .nullish()
      .describe("When true, only uncategorized / inbox transactions."),
    limit: z.number().int().min(1).max(100).nullish(),
    cursor: z.string().nullish(),
  }),
  async execute(input, ctx) {
    const from = input.from ? new Date(input.from) : undefined;
    const to = input.to ? new Date(input.to) : undefined;
    if (from && Number.isNaN(from.getTime())) {
      return { status: "error" as const, error: "Invalid `from` date." };
    }
    if (to && Number.isNaN(to.getTime())) {
      return { status: "error" as const, error: "Invalid `to` date." };
    }

    const result = await withFinanceUserRead(
      ctx.session.auth.current,
      async () => {
        const accounts = await countFinanceAccounts();
        if (accounts === 0) {
          return null;
        }
        return buildTransactionsPayload({
          q: input.q ?? undefined,
          from,
          to,
          accountId: input.accountId ?? undefined,
          entityId: input.entityId ?? undefined,
          type: input.type ?? undefined,
          inboxOnly: input.inboxOnly ?? undefined,
          limit: input.limit ?? 40,
          cursor: input.cursor ?? undefined,
        });
      },
    );

    if (!result.ok) {
      return { status: "error" as const, error: result.error };
    }
    if (result.data === null) {
      return {
        status: "needs_connect" as const,
        connect: getQuickConnectionPrompt("finances"),
        error: "No finance accounts found. Connect a bank in Settings → Money → Bank feeds (/settings/money/bank-feeds). Do not invent transactions.",
      };
    }

    return {
      status: "ok" as const,
      taxEvidence: "Ledger matches only. Do not infer confirmed tax payments, jurisdiction or tax year.",
      items: result.data.items.map((t) => ({
        id: t.id,
        date: t.date,
        memo: t.memo,
        amount: t.amount,
        amountLabel: t.amountLabel,
        type: t.type,
        account: t.account,
        category: t.category
          ? {
              name: t.category.name,
              groupName: t.category.groupName,
              slug: t.category.slug,
            }
          : null,
        merchant: t.merchant,
        bill: t.bill,
        pending: t.pending,
        importIssue: t.plaidReviewReason ?? null,
        status: t.status === "cleared" ? "reviewed" : t.status,
      })),
      nextCursor: result.data.nextCursor,
      hasMore: result.data.hasMore,
    };
  },
});
