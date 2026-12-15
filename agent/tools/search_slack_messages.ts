import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchSlackMessages } from "@/lib/connections/slack-api";
import { requirePrincipalUser } from "#lib/principal.js";

/**
 * Search Slack messages the signed-in user can access via Vercel Connect.
 */
export default defineTool({
  deferred: true,
  description:
    "Search Slack messages the user can access. Requires the Slack connection. " +
    "Use for finding threads or recent mentions — not for posting.",
  inputSchema: z.object({
    query: z.string().min(1).max(200),
    channel: z.string().max(120).optional(),
    limit: z.number().int().min(1).max(25).default(10),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { success: false as const, error: auth.error };
    }
    try {
      const matches = await searchSlackMessages({
        userId: auth.userId,
        query: input.query,
        channel: input.channel,
        limit: input.limit,
      });
      return {
        success: true as const,
        query: input.query,
        channel: input.channel ?? null,
        count: matches.length,
        matches,
      };
    } catch (error) {
      return {
        success: false as const,
        error:
          error instanceof Error
            ? error.message
            : "Could not search Slack messages.",
      };
    }
  },
});
