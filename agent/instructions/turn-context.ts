import { defineDynamic, defineInstructions } from "eve/instructions";

import { readTurnClientIntent } from "../lib/turn-context.ts";

// project-context owns syncing turnClientIntent, including a verified
// @mention. Reading the raw mode here must not overwrite that resolution.

export default defineDynamic(async (ctx) => {
  const intent = readTurnClientIntent(await ctx.messages());
  if (!intent.ephemeral) {
    return null;
  }
  return defineInstructions({
    role: "system",
    content: [
      "# Ephemeral chat mode",
      "",
      "This session is a temporary, off-the-record chat.",
      "- Do NOT call `profile__save_memory`, `add_agent_memory`, or persist facts from this conversation into long-term memory.",
      "- Do NOT write to the Wiki, Profile, Projects, Goals, or Issues unless the user explicitly asks you to save a specific item in their message.",
    ].join("\n"),
  });
});
