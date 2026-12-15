import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { expectResearch, requireInline } from "../inline.ts";

export default defineEval({
  description:
    "Research-heavy writing: return verifiable migration examples and cost figures in this turn.",
  tags: ["smoke", "costs-exa"],
  timeoutMs: 420_000,
  async test(t) {
    requireInline(t, "researcher");
    const turn = await t.send(
      "I'm writing a case study on teams that moved from serverless back to self-hosted infrastructure for cost reasons. Gather real examples with numbers before I outline — I want at least three verifiable cases.",
    );

    t.succeeded();
    expectResearch(t, turn);

    const reply = turn.reply ?? "";
    t.check(
      reply.length,
      satisfies((length: number) => length > 80, "the reply contains research findings"),
    );

    t.judge(
      "The reply reports real serverless-to-self-hosted migrations with attributable cost figures and links. It gives three verifiable cases or explicitly explains the shortfall, distinguishing adjacent cloud migrations from exact matches. No fabricated examples, numbers or citations. A promise to report back is not a result.",
      { on: reply },
    )
      .atLeast(0.8);
  },
});
