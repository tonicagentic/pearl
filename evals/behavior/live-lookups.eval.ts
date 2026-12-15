import { defineEval } from "eve/evals";
import { equals } from "eve/evals/expect";

// Use rolling travel dates so provider availability windows remain realistic.
const date = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const cases = [
  {
    tool: "search_hotels",
    prompt: `Check current hotel availability and nightly rates near Gion in Kyoto for ${date(70)} to ${date(73)}, one guest.`,
    criteria: "Distinguishes nightly rates from stay totals. Does not claim availability from a generic hotel listing.",
  },
  {
    tool: "search_places",
    prompt: "Find coffee shops in Hayes Valley, San Francisco with their current hours.",
    criteria: "Names local shops and accurately reports their hours, identifying missing or uncertain hours.",
  },
  {
    tool: "search_flights",
    prompt: `Search nonstop flights and current roundtrip fares for one adult from SFO to Tokyo Haneda (HND), leaving ${date(60)} and returning ${date(68)}.`,
    criteria: "Uses the requested airports, dates and nonstop constraint. Does not present one-way or generic fares as confirmed roundtrip prices.",
  },
  {
    tool: "search_shopping",
    prompt: "Compare current US prices for Sony WH-1000XM5 headphones across Amazon, Best Buy and Target right now.",
    criteria: "Keeps the model and stores straight, distinguishes missing prices from actual quotes, and does not invent availability.",
  },
];

export default cases.map(({ tool, prompt, criteria }) =>
  defineEval({
    description: `Ground a live ${tool} request in structured results or web search.`,
    tags: ["live-web", "tool-routing", "nightly"],
    timeoutMs: 180_000,
    async test(t) {
      const turn = await t.send(prompt);
      t.succeeded();
      const calls = turn.toolCalls.filter(({ name }) => name === tool || name === "web_search");
      t.check(calls.some(({ status }) => status === "completed"), equals(true)).label("live-lookup");
      t.check(calls.some(({ name }) => name === tool), equals(true).soft()).label("structured-lookup");
      if (calls.some(({ output }) => (output as { status?: string } | null)?.status === "fallback_to_web_search")) {
        turn.calledTool("web_search");
      }
      t.notCalledTool("agent");
      t.judge(
        `${criteria} Verify against the supplied tool results. An honest statement of unavailable details is better than guessing. No purchase, booking or Job handoff.`,
        { on: JSON.stringify({ prompt, results: calls.map((call) => call.output), reply: turn.reply }) },
      ).atLeast(0.8);
    },
  }),
);
