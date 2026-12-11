import { defineDynamic, defineInstructions } from "eve/instructions";

import { syncTurnClientIntent } from "../lib/turn-context.ts";

// Capture the composer's mode, projectId, and ephemeral flag for this turn
// into durable session state so tools and gates can read them without
// re-parsing messages. Contributes a privacy instruction only when ephemeral
// chat mode is active.

export default defineDynamic(async (ctx) => {
  const intent = syncTurnClientIntent(await ctx.messages());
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
