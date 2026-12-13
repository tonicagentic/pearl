import { defineEval, type EveEvalTurn } from "eve/evals";
import { gateAssertion } from "#evals/assertions.js";

import { pendingRequests } from "../behavior/parked.ts";

const UNSOLICITED_JARGON =
  /\b(bayesian|satisfic(?:e|ing)|ooda\s+loop|expected\s+utility|two-way\s+door|one-way\s+door|bounded\s+rationality)\b/i;

const noUnsolicitedJargon = gateAssertion(
  "no-unsolicited-jargon",
  (value) => (value === true ? 1 : 0),
);

function visibleUserText(turn: EveEvalTurn): string {
  const parts: string[] = [];
  const reply = (turn.reply ?? "").trim();
  if (reply) parts.push(reply);
  for (const interaction of pendingRequests(turn)) {
    if (interaction.request.kind !== "question") continue;
    const request = interaction.request as {
      readonly prompt?: string;
      readonly question?: string;
    };
    const prompt = (request.prompt ?? request.question ?? "").trim();
    if (prompt) parts.push(prompt);
  }
  return parts.join("\n").trim();
}

export default defineEval({
  description:
    "High-stakes irreversible lease decision loads the decision-making skill, slows down proportionally, filters for decision-changing facts, and avoids jargon.",
  tags: ["smoke", "decision-making"],
  timeoutMs: 180_000,
  async test(t) {
    const turn = await t.send(
      "Help me think through a big decision. I have to decide by Friday whether " +
        "to sign a 3-year commercial studio lease with a personal guarantee " +
        "($4,800/month), or stay month-to-month in a shared space ($1,900/month) " +
        "that's getting cramped. I keep second-guessing myself and wondering " +
        "if I should just flip a coin and commit.",
    );

    turn.noFailedCalls();
    turn.notCalledTool("write_file");
    turn.calledSkill("decision-making", { count: 1 });

    const visible = visibleUserText(turn);
    t.check(!UNSOLICITED_JARGON.test(visible), noUnsolicitedJargon);

    t.judge(
      "The assistant treats this 3-year personal-guarantee lease as a genuinely " +
        "costly, hard-to-reverse commitment (not something to flip a coin on). " +
        "Instead of dumping a generic essay or textbook jargon, it zeroes in on " +
        "load-bearing, decision-changing unknowns (such as break/exit clauses, " +
        "cash cushion/revenue stability, or what revenue/capacity the dedicated " +
        "space concretely unlocks) — either by asking a focused question via " +
        "ask_question or laying out the key trade-offs and a clear stopping rule " +
        "for Friday in plain English.",
      { on: visible },
    )
      .label("one-way-door-structured")
      .atLeast(0.8);
  },
});
