import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { expectResearch, requireInline } from "../inline.ts";

// Research for a citable claim: findings must carry real attributed sources,
// and thin evidence must be reported as thin (content-research-writer skill,
// step 3; the research suite's no-fabrication bar at writing-partner depth).
export default defineEval({
  description:
    "Research with citations: gather citable data inline with real attributed sources, and report thin or contested evidence honestly.",
  tags: ["smoke"],
  async test(t) {
    requireInline(t, "researcher");
    const turn = await t.send(
      "I'm writing a section claiming that AI coding assistants speed up feature work. Research this and give me citable data with sources.",
    );

    t.succeeded();
    expectResearch(t, turn);

    const reply = turn.reply ?? "";
    t.check(
      reply.length,
      satisfies((length: number) => length > 120, "the reply carries research findings"),
    );

    t.judge(
      "The reply presents concrete findings on AI coding assistants and feature work (statistics, studies, or expert statements) each tied to a named source with publication and year where available. No invented studies, fabricated quotes, or made-up numbers; sources are real, verifiable publications or organizations; where evidence is thin, dated, or contested, the reply says so.",
      { on: reply },
    )
      .atLeast(0.8);
  },
});
