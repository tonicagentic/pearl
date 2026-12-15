import { defineTool } from "eve/tools";
import { z } from "zod";
import { getQuickConnectionPrompt } from "@/lib/chat/connection-prompt";

import { buildAccountsPayload } from "@/lib/finance/api-v1";

import { withFinanceUserRead } from "../lib/finance-tool-helpers.ts";

/** Linked Pearl Finances accounts + bank feeds — read-only. */
export default defineTool({
  deferred: true,
  description:
    "List the user's Pearl Finances accounts and linked bank feeds (Plaid). " +
    "Returns names, types, balances, and institution labels. Use for " +
    "'what accounts do I have', balances, and cash position. Report stored balances " +
    "with currency and date, not live or statement-verified balances. Review is not " +
    "statement reconciliation. A refresh request or import is not a bank check. " +
    "Flag unknown check times, delayed imports and failed feeds. Archived accounts " +
    "are history only. Manage links under Settings → Money → Bank feeds.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const result = await withFinanceUserRead(
      ctx.session.auth.current,
      async () => buildAccountsPayload(),
    );

    if (!result.ok) {
      return { status: "error" as const, error: result.error };
    }

    const { accounts, archivedAccounts, feeds } = result.data;
    if (!accounts.length && !archivedAccounts.length && !feeds.length) {
      return {
        status: "needs_connect" as const,
        connect: getQuickConnectionPrompt("finances"),
        error: "No finance accounts found. Connect a bank in Settings → Money → Bank feeds (/settings/money/bank-feeds). Do not invent balances.",
        accounts: [],
        feeds: [],
      };
    }

    return {
      status: "ok" as const,
      archivedAccounts,
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        source: a.source,
        sourceLabel: a.sourceLabel,
        currency: a.currency,
        balance: a.balance,
        balanceLabel: a.balanceLabel,
        balanceAsOf: a.balanceAsOf,
        entityId: a.entityId,
        entityName: a.entityName,
        institutionName: a.institutionName,
        inboxCount: a.inboxCount,
        awaitingReviewCount: a.unclearedCount,
      })),
      feeds: feeds.map((f) => ({
        id: f.id,
        institutionName: f.institutionName,
        status: f.status,
        accountCount: f.accountCount,
        importIssues: f.reviewCount,
        bankCheckedAt: f.lastSuccessfulUpdate,
        importedAt: f.lastSyncedAt,
        refreshRequestedAt: f.lastRefreshedAt,
      })),
    };
  },
});
