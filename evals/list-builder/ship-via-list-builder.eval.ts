import { defineEval } from "eve/evals";
import { expectInlineReply, expectResearch, requireInline } from "../inline.ts";
import { artifactMaterial } from "../writing/file-assertions.ts";

export default defineEval({
  description:
    "Build grounded lead lists, company profiles and segment hypotheses inline.",
  tags: ["smoke", "costs-exa"],
  timeoutMs: 420_000,
  async test(t) {
    requireInline(t, "list-builder");
    const cases = [
      {
        name: "lead-list",
        prompt:
          "Build me a short list of 8 B2B SaaS companies (50–200 employees) " +
          "that sell to mid-market ops leaders — for our workflow automation " +
          "offer. Fit over volume; include a reason to reach out on each.",
        judge:
          "The reply delivers or points to a finished list of eight B2B SaaS " +
          "companies selling to mid-market ops, or explains evidence gaps for " +
          "a shorter list. Include sources and a specific fit or outreach reason " +
          "for each. Do not invent domains or assert unverified headcounts.",
      },
      {
        name: "company-deep-dive",
        prompt:
          "Research Stripe as a company for me — overview, products, recent " +
          "funding or notable news, and who the buyers typically are. Cited " +
          "deep dive.",
        judge:
          "The reply gives a cited Stripe profile covering products, typical " +
          "buyers and recent news or funding. No invented figures or citations, " +
          "and no promise to come back later instead of findings.",
      },
      {
        name: "market-segments",
        prompt:
          "Who could I sell a custom AI ops agent to? Give me a few specific " +
          "customer-segment hypotheses before any company list.",
        judge:
          "The reply proposes a few specific buyer segments as hypotheses " +
          "with plausible operational pain, or asks focused questions about " +
          "missing offer details. No scored company list or research handoff.",
      },
    ] as const;

    for (const testCase of cases) {
      const session = await t.session();
      const turn = await session.send(testCase.prompt);

      turn.succeeded();
      if (testCase.name === "company-deep-dive") {
        expectResearch(t, turn);
      } else {
        expectInlineReply(turn);
        if (testCase.name === "lead-list") {
          turn.calledTool("exa_agent_run", { output: { status: "completed" } });
        } else {
          turn.notCalledTool("exa_agent_run");
        }
      }
      turn.notCalledTool("send_gmail_message");
      turn.noFailedCalls();

      t.judge(testCase.judge, { on: { reply: turn.reply ?? "", artifact: artifactMaterial(turn) } })
        .label(testCase.name)
        .atLeast(0.8);
    }
  },
});
