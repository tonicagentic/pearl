import { defineEval } from "eve/evals";

// Same synthetic two-turn conversation as bench:chat. This is a model
// control, not a substitute for recording send-to-paint on a real client.
export default defineEval({
  description: "Answer a simple factual question, then resolve an ambiguous pronoun in the same conversation.",
  tags: ["smoke", "multi-turn"],
  async test(t) {
    for (const clientContext of [{ eveModelSelection: "gpt-6.2-sol" }, undefined]) {
      const session = await t.session();
      const first = await session.send("What is the capital of Portugal?", { clientContext });
      first.messageIncludes(/\bLisbon\b/i);
      const next = await session.send("Which river flows through it?", { clientContext });
      next.messageIncludes(/\b(Tagus|Tejo)\b/i);
    }
    t.notCalledTool("web_search");
    t.notCalledTool("agent");
    t.succeeded();
  },
});
