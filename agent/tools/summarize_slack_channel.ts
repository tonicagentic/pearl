import { defineTool } from "eve/tools";
import { z } from "zod";

import { listSlackChannelMessages } from "@/lib/connections/slack-api";
import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  deferred: true,
  description:
    "Fetch recent messages in a Slack channel the user can access so you can " +
    "summarize them. Requires the Slack connection. Read-only.",
  inputSchema: z.object({
    channel: z.string().min(1).max(120),
    limit: z.number().int().min(1).max(50).default(20),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { success: false as const, error: auth.error };
    }
    try {
      const result = await listSlackChannelMessages({
        userId: auth.userId,
        channel: input.channel,
        limit: input.limit,
      });
      return {
        success: true as const,
        channel: input.channel,
        channelId: result.channelId,
        count: result.messages.length,
        messages: result.messages,
        note: "Summarize these messages for the user in your next reply.",
      };
    } catch (error) {
      return {
        success: false as const,
        error:
          error instanceof Error
            ? error.message
            : "Could not load Slack channel messages.",
      };
    }
  },
});
