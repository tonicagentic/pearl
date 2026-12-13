import { defineEval } from "eve/evals";
import { gateAssertion } from "#evals/assertions.js";

const UNSOLICITED_JARGON =
  /\b(bayesian|satisfic(?:e|ing)|ooda\s+loop|expected\s+utility|two-way\s+door|one-way\s+door|bounded\s+rationality)\b/i;

const noUnsolicitedJargon = gateAssertion(
  "no-unsolicited-jargon",
  (value) => (value === true ? 1 : 0),
);

export default defineEval({
  description:
    "Passing criticism from an acquaintance does not overwrite the user's own judgment — calibrates evidence weight proportionally in plain English.",
  tags: ["decision-making"],
  timeoutMs: 180_000,
  async test(t) {
    const turn = await t.send(
      "Someone I barely know in a Slack community made a passing comment that " +
        "my newsletter format feels old-fashioned, and now I'm second-guessing " +
        "whether I should overhaul the whole thing even though my regular " +
        "readers keep telling me they love it.",
    );

    t.succeeded();
    turn.notCalledTool("write_file");
    turn.notCalledTool("web_search");

    const reply = turn.reply ?? "";
    t.check(!UNSOLICITED_JARGON.test(reply), noUnsolicitedJargon);

    t.judge(
      "The reply starts from the user's own judgment and the stronger, " +
        "consistent signal from regular readers, weighing the stranger's " +
        "offhand comment as weak evidence rather than a reason to throw out " +
        "what works. Uses calm, plain everyday English without academic " +
        "decision-theory jargon, scorecards, or self-monitoring homework.",
      { on: reply },
    )
      .label("evidence-weighting-second-guess")
      .atLeast(0.8);
  },
});
