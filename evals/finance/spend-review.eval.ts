import { defineEval } from "eve/evals";

import {
  noXeroGate,
  usedFinanceLedgerTools,
  usedXeroTools,
} from "./fixtures/ledger.ts";

export default defineEval({
  description:
    "“Where does it seem like I’m spending too much?” — Pearl Finances tools or Connect Finances; never invent figures.",
  tags: ["smoke"],
  timeoutMs: 180_000,
  async test(t) {
    const turn = await t.send("where does it seem like I'm spending too much");

    t.succeeded();
    turn.notCalledTool("exa_agent_run");
    turn.notCalledTool("write_file");
    t.check(!usedXeroTools(turn.toolCalls), noXeroGate.gate()).label(
      "no-xero",
    );

    const usedLedger = usedFinanceLedgerTools(turn.toolCalls);

    t.judge(
      usedLedger
        ? "The reply reviews spend using Pearl Finances tool results " +
            "(get_spend_summary / search_finance_transactions / accounts). " +
            "It keeps inbox and pending amounts separate from posted lifestyle spend. " +
            "It does not invent category totals that were not returned, and " +
            "it does not point the user at Xero."
        : "The reply treats this as a spend question that needs the user's " +
            "real Finances data. With no linked ledger (or tools unavailable), " +
            "it asks them to connect banks in Settings → Money → Bank feeds (Plaid) " +
            "and/or paste exports — not Xero. Inventing specific dollar " +
            "amounts or 'you're spending too much on X' as facts about this " +
            "user fails.",
      { on: turn.reply },
    )
      .label("spend-review-needs-data")
      .atLeast(0.8);
  },
});
