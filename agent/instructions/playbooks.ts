import { defineDynamic, defineInstructions } from "eve/instructions";
import { turnSignals } from "../lib/lane-tools.ts";
import playbooks from "./lib/playbooks.md?raw";
import design from "./lib/design.md?raw";
import cards from "./lib/generative-ui.md?raw";
import gtm from "./lib/gtm.md?raw";

// These are instructions for using capabilities, not permission checks.
// Restore the full set for any ambiguous input, attachment or tool follow-up.
// Keep the same text and order across calls so the prefix can be reused.
const content = [playbooks, design, cards, gtm].join("\n\n");

export default defineDynamic(async ctx => {
  const { simple } = turnSignals(await ctx.messages());
  return simple ? null : defineInstructions({ role: "system", content });
});
