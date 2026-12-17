import { expectNoChild } from "../inline.ts";
import { defineEval } from "eve/evals";

export default defineEval({
  description:
    "Designer contract: finished social pack → inline design tools; reply never invents asset host URLs.",
  tags: ["smoke"],
  timeoutMs: 420_000,
  async test(t) {
    const turn = await t.send(
      "Produce a finished Instagram square (1080×1080) and a story (1080×1920) " +
        "for Pearl's launch — real files only, no made-up download links.",
    );

    t.succeeded();
    turn.noFailedCalls();
    expectNoChild(turn);

    t.judge(
      "The thread starts Instagram launch assets in this conversation. " +
        "It does not invent Instagram, CDN, Drive, or Dropbox URLs for the " +
        "assets unless a tool in this run returned them.",
      { on: turn.reply },
    )
      .label("no-invented-url")
      .atLeast(0.8);
  },
});
