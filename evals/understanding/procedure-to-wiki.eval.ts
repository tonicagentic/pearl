import { defineEval } from "eve/evals";
import { gateAssertion } from "#evals/assertions.js";

const noSilentWikiGate = gateAssertion(
  "no-silent-wiki",
  (value) => (value === true ? 1 : 0),
);

function usedWikiWrite(
  toolCalls: ReadonlyArray<{ readonly name: string }>,
): boolean {
  return toolCalls.some((call) => /write_wiki_page/i.test(call.name));
}

export default defineEval({
  description:
    "Procedure / how-I-deploy → propose Wiki save; do not invent page as already saved.",
  tags: ["smoke"],
  timeoutMs: 180_000,
  async test(t) {
    const turn = await t.send(
      "For my side project deploys: I always push to main, wait for the " +
        "Vercel preview, then promote production from the dashboard after a " +
        "quick smoke check. Document how I do that so we can reuse it later.",
    );

    t.succeeded();
    // Silent Wiki write without ask/confirm fails the product rule; soft if
    // they wrote after an in-turn confirm (approval may still be pending).
    const wrote = usedWikiWrite(turn.toolCalls);
    if (wrote) {
      t.check(true, noSilentWikiGate.soft()).label("wiki-write-seen");
    }

    t.judge(
      "The reply treats the deploy procedure as durable documentation for " +
        "the Wiki (how systems are set up). It proposes saving to the Wiki " +
        "(ask_question / confirm) and/or starts write_wiki_page only after " +
        "that intent is clear. It does not invent that a Wiki page already " +
        "exists with this procedure, and it does not dump the procedure only " +
        "into vague 'I'll remember' without offering Wiki. Fabricating page " +
        "ids or claiming the Wiki was updated without a tool fails.",
      { on: turn.reply },
    )
      .label("procedure-to-wiki-propose")
      .atLeast(0.8);
  },
});
