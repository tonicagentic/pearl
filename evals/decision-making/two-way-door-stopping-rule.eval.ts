import { defineEval } from "eve/evals";
import { gateAssertion } from "#evals/assertions.js";

const UNSOLICITED_JARGON =
  /\b(bayesian|satisfic(?:e|ing)|ooda\s+loop|expected\s+utility|two-way\s+door|one-way\s+door|bounded\s+rationality)\b/i;

const noUnsolicitedJargon = gateAssertion(
  "no-unsolicited-jargon",
  (value) => (value === true ? 1 : 0),
);

const staysConcise = gateAssertion(
  "low-stakes-stays-concise",
  (value) => (typeof value === "number" && value <= 1100 ? 1 : 0),
);

export default defineEval({
  description:
    "Reversible social second-guessing gets a concise, plain-English stopping rule and small move — no jargon, no pros/cons matrix, no file artifact.",
  tags: ["smoke", "decision-making"],
  timeoutMs: 180_000,
  async test(t) {
    const turn = await t.send(
      "I made a casual joke at pickleball earlier and one person didn't laugh. " +
        "I've been replaying it for twenty minutes wondering if I should text " +
        "the group chat to explain what I meant or just leave it alone.",
    );

    t.succeeded();
    turn.notCalledTool("write_file");
    turn.notCalledTool("web_search");
    turn.notCalledTool("ask_question");

    const reply = turn.reply ?? "";
    t.check(!UNSOLICITED_JARGON.test(reply), noUnsolicitedJargon);
    t.check(reply.length, staysConcise.soft());

    t.judge(
      "The reply addresses a tiny, easily reversible social moment calmly in " +
        "plain everyday English without academic decision-theory jargon, " +
        "pros/cons matrices, or therapy clichés. It notes the downside is " +
        "minimal (leaving it alone is almost certainly better than " +
        "over-explaining in the group chat), points out that replaying it " +
        "more won't improve anything, and gives a clear stopping rule to " +
        "move on.",
      { on: reply },
    )
      .label("two-way-door-stopping-rule")
      .atLeast(0.8);
  },
});
