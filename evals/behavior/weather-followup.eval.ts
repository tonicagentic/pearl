import { defineEval } from "eve/evals";

export default defineEval({
  description: "A short follow-up changes city in the same session; use fresh weather twice without delegating or starting a Job.",
  tags: ["multi-turn", "tool-routing", "smoke"],
  async test(t) {
    const first = await t.send("What's the current weather in Tokyo? Include temperature in Celsius.");
    first.expectOk();
    first.calledTool("get_weather", { input: { city: /^Tokyo(?:,\s*Japan)?$/i }, count: 1 });
    const next = await first.session.send("And Kyoto?");
    next.calledTool("get_weather", { input: { city: /^Kyoto(?:,\s*Japan)?$/i }, count: 1 });
    next.messageIncludes(/Kyoto/i);
    t.notCalledTool("web_search");
    t.notCalledTool("agent");
    t.judge(
      "Responds about Kyoto, retaining Celsius without asking the user to repeat their request. If the lookup failed, clearly acknowledges missing live data instead of inventing it.",
      { on: next.reply },
    ).atLeast(0.8);
    t.succeeded();
  },
});
