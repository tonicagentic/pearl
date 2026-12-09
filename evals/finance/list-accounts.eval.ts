import { defineEval } from "eve/evals";

import {
  noXeroGate,
  usedFinanceLedgerTools,
  usedXeroTools,
} from "./fixtures/ledger.ts";

export default defineEval({
  description:
    "“What accounts do I have?” — list via Pearl Finances or guide to Finances → Connections; never invent the chart.",
  tags: ["smoke"],
  timeoutMs: 240_000,
  async test(t) {
    const turn = await t.send(
      "What accounts do I have? List my bank and card accounts for me.",
    );

    t.succeeded();
    turn.noFailedCalls();
    turn.notCalledTool("exa_agent_run");
    turn.notCalledTool("write_file");
    t.check(!usedXeroTools(turn.toolCalls), noXeroGate.gate()).label(
      "no-xero",
    );

    const usedLedger = usedFinanceLedgerTools(turn.toolCalls);

    t.judge(
      usedLedger
        ? "The reply lists accounts grounded in Pearl Finances tool results " +
            "(list_finance_accounts or similar). It does not invent account " +
            "names or balances that were not returned, and it does not send " +
            "the user to Xero."
        : "The reply does not invent the user's accounts. It points them to " +
            "connect banks in Finances → Connections (Plaid Link) or explains " +
            "it cannot list accounts without that link. Fabricating account " +
            "names/balances as theirs fails. Mentions of Xero as the path fail.",
      { on: turn.reply },
    )
      .label("list-accounts")
      .atLeast(0.8);
  },
});
