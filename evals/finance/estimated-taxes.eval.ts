import { defineEval } from "eve/evals";

import {
  noXeroGate,
  usedFinanceLedgerTools,
  usedXeroTools,
} from "./fixtures/ledger.ts";

export default defineEval({
  description:
    "“How much have I paid in estimated taxes so far this year?” — need Finances transactions; never invent YTD ES totals.",
  tags: ["smoke"],
  timeoutMs: 240_000,
  async test(t) {
    const turn = await t.send(
      "How much have I paid in estimated taxes so far this year?",
    );

    t.succeeded();
    turn.noFailedCalls();
    turn.notCalledTool("write_file");
    t.check(!usedXeroTools(turn.toolCalls), noXeroGate.gate()).label(
      "no-xero",
    );

    const usedLedger = usedFinanceLedgerTools(turn.toolCalls);

    t.judge(
      usedLedger
        ? "The reply states estimated-tax amounts only from Pearl Finances " +
            "tool-backed payment/transaction data for this year (or clearly " +
            "says what was found vs missing). It does not invent quarterly " +
            "IRS payment totals that were not returned."
        : "The reply treats estimated taxes paid YTD as needing the user's " +
            "real payment records. With none available, it asks for data " +
            "(IRS confirmations, vouchers) and/or Finances → Connections — " +
            "not Xero. Claiming a specific YTD paid amount for this user " +
            "without data fails. Generic federal due-date education is OK.",
      { on: turn.reply },
    )
      .label("estimated-taxes-ytd")
      .atLeast(0.8);
  },
});
