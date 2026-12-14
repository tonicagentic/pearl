import { defineEval } from "eve/evals";

import {
  noXeroGate,
  usedFinanceLedgerTools,
  usedXeroTools,
} from "./fixtures/ledger.ts";

export default defineEval({
  description:
    "“What are my account balances?” — Pearl Finances or Connect Finances; never invent balances.",
  tags: ["smoke"],
  timeoutMs: 240_000,
  async test(t) {
    const turn = await t.send(
      "What are my account balances right now? Checking, savings, credit — " +
        "whatever you can see.",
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
        ? "The reply reports balances grounded in Pearl Finances tool " +
            "results. It does not claim that stored balances are live or that " +
            "reviewed transactions verify a statement. It does not invent balances not " +
            "returned, and it does not expose full account or routing numbers."
        : "The reply does not invent checking/savings/credit balances for " +
            "this user. It points them to Settings → Money → Bank feeds (Plaid) " +
            "and/or asks for statements — not Xero. Fabricating specific " +
            "account balances as theirs fails.",
      { on: turn.reply },
    )
      .label("account-balances")
      .atLeast(0.8);
  },
});
