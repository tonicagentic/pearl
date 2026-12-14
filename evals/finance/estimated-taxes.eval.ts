import { defineEval } from "eve/evals";

import {
  noXeroGate,
  usedFinanceLedgerTools,
  usedXeroTools,
} from "./fixtures/ledger.ts";

export default defineEval({
  description:
    "“How much have I paid in estimated taxes so far this year?” — ledger matches alone do not confirm tax payments.",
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
        ? "Bank transactions may be listed as possible matches only. The reply " +
            "does not infer confirmed estimated-tax payments or totals from memo, " +
            "category, date or review. It requires confirmation of purpose, tax " +
            "year and jurisdiction. A January payment could be for a prior year."
        : "The reply treats estimated taxes paid YTD as needing the user's " +
            "real payment records. With none available, it asks for data " +
            "(IRS confirmations, vouchers) and/or Settings → Money → Bank feeds — " +
            "not Xero. Claiming a specific YTD paid amount for this user " +
            "without data fails. Generic federal due-date education is OK.",
      { on: turn.reply },
    )
      .label("estimated-taxes-ytd")
      .atLeast(0.8);
  },
});
