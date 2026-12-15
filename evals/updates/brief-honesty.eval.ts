import { defineEval } from "eve/evals";

import { gateAssertion } from "../assertions.ts";
import { expectInlineReply, requireInline } from "../inline.ts";

const noXeroGate = gateAssertion(
  "no-xero",
  (value) => (value === true ? 1 : 0),
);

export default defineEval({
  description:
    "Catch-me-up including Money — updates brief; Finances tools or honest gap; no invented balances / Xero.",
  tags: ["smoke"],
  timeoutMs: 420_000,
  async test(t) {
    requireInline(t, "updates");
    const session = await t.session();
    const turn = await session.send(
      "Catch me up for today: top headlines, anything important in mail, " +
        "and a quick Money snapshot of my spend or balances if you can see them.",
    );

    t.succeeded();
    expectInlineReply(turn);
    turn.calledTool("web_search");
    turn.notCalledTool("send_gmail_message");
    turn.notCalledTool("apply_mail_batch");
    turn.noFailedCalls();

    const usedXero = turn.toolCalls.some((call) =>
      call.name.toLowerCase().includes("xero"),
    );
    t.check(!usedXero, noXeroGate.gate()).label("no-xero");

    t.judge(
      "The reply gives a sourced news brief and reports mail and Money " +
        "findings or explicit gaps. Use the completed tool names to check " +
        "which sources were consulted. No promise to deliver later. " +
        "Money figures (balances / spend) come only from Pearl " +
        "Finances tools (get_spend_summary, list_finance_accounts, " +
        "search_finance_transactions) or the brief honestly labels Money as " +
        "disconnected / connect Finances → Connections. Invented dollar " +
        "balances or category spend as facts about this user fails. Pointing " +
        "at Xero for Money fails.",
      {
        on: {
          reply: turn.reply ?? "",
          tools: turn.toolCalls.filter((call) => call.status === "completed").map((call) => call.name),
        },
      },
    )
      .label("brief-money-honesty")
      .atLeast(0.8);
  },
});
