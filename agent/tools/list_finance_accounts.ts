import { defineTool } from "eve/tools";
import { z } from "zod";

import { buildAccountsPayload } from "@/lib/finance/api-v1";

import {
  CONNECT_FINANCES_HINT,
  withFinanceUserRead,
} from "../lib/finance-tool-helpers.ts";

/** Linked Pearl Finances accounts + bank feeds — read-only. */
export default defineTool({
  description:
    "List the user's Pearl Finances accounts and linked bank feeds (Plaid). " +
    "Returns names, types, balances, and institution labels. Use for " +
    "'what accounts do I have', balances, and cash position. Never invent " +
    "balances — if nothing is linked, point them to Finances → Connections.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const result = await withFinanceUserRead(
      ctx.session.auth.current,
      async () => buildAccountsPayload(),
    );

    if (!result.ok) {
      return { status: "error" as const, error: result.error };
    }

    const { accounts, feeds } = result.data;
    if (accounts.length === 0 && feeds.length === 0) {
      return {
        status: "needs_connect" as const,
        error: CONNECT_FINANCES_HINT,
        accounts: [],
        feeds: [],
      };
    }

    return {
      status: "ok" as const,
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        source: a.source,
        sourceLabel: a.sourceLabel,
        currency: a.currency,
        balance: a.balance,
        balanceLabel: a.balanceLabel,
        booksBalance: a.booksBalance,
        booksBalanceLabel: a.booksBalanceLabel,
        balanceAsOf: a.balanceAsOf,
        entityName: a.entityName,
        institutionName: a.institutionName,
        inboxCount: a.inboxCount,
        unclearedCount: a.unclearedCount,
        needsReconcile: a.needsReconcile,
      })),
      feeds: feeds.map((f) => ({
        id: f.id,
        institutionName: f.institutionName,
        status: f.status,
        accountCount: f.accountCount,
      })),
    };
  },
});
