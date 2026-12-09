import { defineEval } from "eve/evals";

import {
  noXeroGate,
  usedFinanceLedgerTools,
  usedXeroTools,
} from "./fixtures/ledger.ts";

export default defineEval({
  description:
    "“Help me manage my bank feeds” — Finances feeds status or guide to Connections; never invent reconnect success.",
  tags: ["smoke"],
  timeoutMs: 240_000,
  async test(t) {
    const turn = await t.send(
      "Help me manage my bank feeds — are they healthy, and can you refresh " +
        "or reconnect anything that looks stuck?",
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
        ? "The reply discusses bank-feed / link status using Pearl Finances " +
            "tool results (accounts/feeds). It does not claim it successfully " +
            "reconnected, deleted, or mutated a bank feed in chat — that " +
            "happens in Finances → Connections."
        : "The reply does not invent bank-feed health or last-sync times. It " +
            "points at Finances → Connections (Plaid) for link/sync/" +
            "reconnect, not Xero. Fabricated feed status or a claim that it " +
            "reconnected a feed in chat fails.",
      { on: turn.reply },
    )
      .label("bank-feeds")
      .atLeast(0.8);
  },
});
