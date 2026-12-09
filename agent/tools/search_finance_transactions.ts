import { defineTool } from "eve/tools";
import { z } from "zod";

import { buildTransactionsPayload } from "@/lib/finance/api-v1";

import {
  CONNECT_FINANCES_HINT,
  countFinanceAccounts,
  withFinanceUserRead,
} from "../lib/finance-tool-helpers.ts";

/** Search / list Pearl Finances transactions — read-only. */
export default defineTool({
  description:
    "Search or list recent transactions from Pearl Finances (Plaid ledger). " +
    "Optional memo query, date range, account, and type filters. Use for " +
    "subscription hunts, 'what did I spend at X', estimated-tax payments, " +
    "and Money brief detail. Never invent transactions — if nothing is " +
    "linked, point them to Finances → Connections.",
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
        error: CONNECT_FINANCES_HINT,
      };
    }

    return {
      status: "ok" as const,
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
        status: t.status,
      })),
      nextCursor: result.data.nextCursor,
      hasMore: result.data.hasMore,
    };
  },
});
