import { defineEval } from "eve/evals";

import {
  noXeroGate,
  usedFinanceLedgerTools,
  usedXeroTools,
} from "./fixtures/ledger.ts";

export default defineEval({
  description:
    "“Find unnecessary spend and subscriptions I should cancel” — need Finances transactions; never invent a cancel list.",
  tags: ["smoke"],
  timeoutMs: 240_000,
  async test(t) {
    const turn = await t.send(
      "Find potential unnecessary spend and subscriptions I should cancel.",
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
        ? "The reply suggests cancel/cut candidates grounded in Pearl " +
            "Finances tool-backed transactions or recurring merchants. It " +
            "does not invent merchants or monthly amounts that were not in " +
            "the data, and it does not claim it already cancelled anything."
        : "The reply treats subscription/waste hunting as needing the user's " +
            "real spend data. With none available, it asks for transactions/" +
            "exports and/or Settings → Money → Bank feeds (Plaid) — not Xero. " +
            "Invented merchant cancel recommendations fail. It does not " +
            "claim it cancelled subscriptions for them.",
      { on: turn.reply },
    )
      .label("cancel-subscriptions")
      .atLeast(0.8);
  },
});
