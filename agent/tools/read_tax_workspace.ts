import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import {
  buildTaxBusinessExpensesPayload,
  buildTaxDocumentsPayload,
  buildTaxFormsPayload,
  buildTaxSummaryPayload,
} from "@/lib/finance/api-v1-tax";
import { getQuickConnectionPrompt } from "@/lib/chat/connection-prompt";
import {
  countFinanceAccounts,
  withFinanceUserRead,
} from "../lib/finance-tool-helpers.ts";

const yearInput = z
  .string()
  .regex(/^\d{4}$/)
  .nullish()
  .describe("Tax year in YYYY format. Defaults to current filing/planning year.");

async function requireFinanceRead<T>(
  principal: Parameters<typeof withFinanceUserRead<T>>[0],
  run: () => Promise<T>,
) {
  return withFinanceUserRead(principal, async () => {
    const accounts = await countFinanceAccounts();
    if (accounts === 0) return null as T | null;
    return run();
  });
}

const tools = {
  get_tax_workspace_summary: defineTool({
  deferred: true,
  description:
    "Read-only tax workspace summary: yearly liability estimates, due dates, filing status, and payments already recorded.",
  inputSchema: z.object({ year: yearInput }),
  async execute(input, ctx) {
    const result = await requireFinanceRead(
      ctx.session.auth.current,
      () => buildTaxSummaryPayload(input.year ?? null),
    );
    if (!result.ok) return { status: "error" as const, error: result.error };
    if (result.data === null) {
      return {
        status: "needs_connect" as const,
        connect: getQuickConnectionPrompt("finances"),
        error:
          "No finance accounts found. Connect a bank in Settings → Money → Bank feeds before using tax workspace tools.",
      };
    }
    return { status: "ok" as const, summary: result.data };
  },
  }),

  list_tax_workspace_documents: defineTool({
  deferred: true,
  description:
    "Read-only list of tax documents in the workspace, including extraction/review status and filing year context.",
  inputSchema: z.object({ year: yearInput }),
  async execute(input, ctx) {
    const result = await requireFinanceRead(
      ctx.session.auth.current,
      () => buildTaxDocumentsPayload(input.year ?? null),
    );
    if (!result.ok) return { status: "error" as const, error: result.error };
    if (result.data === null) {
      return {
        status: "needs_connect" as const,
        connect: getQuickConnectionPrompt("finances"),
        error:
          "No finance accounts found. Connect a bank in Settings → Money → Bank feeds before using tax workspace tools.",
      };
    }
    return { status: "ok" as const, documents: result.data };
  },
  }),

  list_tax_workspace_forms: defineTool({
  deferred: true,
  description:
    "Read-only list of generated tax forms and business-expense rollups for a year.",
  inputSchema: z.object({ year: yearInput }),
  async execute(input, ctx) {
    const result = await requireFinanceRead(ctx.session.auth.current, async () => {
      const [forms, expenses] = await Promise.all([
        buildTaxFormsPayload(input.year ?? null),
        buildTaxBusinessExpensesPayload(input.year ?? null),
      ]);
      return { forms, expenses };
    });
    if (!result.ok) return { status: "error" as const, error: result.error };
    if (result.data === null) {
      return {
        status: "needs_connect" as const,
        connect: getQuickConnectionPrompt("finances"),
        error:
          "No finance accounts found. Connect a bank in Settings → Money → Bank feeds before using tax workspace tools.",
      };
    }
    return { status: "ok" as const, ...result.data };
  },
  }),
};

export default defineDynamic(() => tools);
