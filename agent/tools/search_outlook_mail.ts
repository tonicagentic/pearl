import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchOutlookMail } from "@/lib/connections/outlook-api";
import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  deferred: true,
  description:
    "Search Outlook / Microsoft 365 mail. Requires the Outlook connection. " +
    "Read-only — use create_outlook_draft for drafts.",
  inputSchema: z.object({
    query: z.string().min(1).max(200),
    limit: z.number().int().min(1).max(25).default(10),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { success: false as const, error: auth.error };
    }
    try {
      const messages = await searchOutlookMail({
        userId: auth.userId,
        query: input.query,
        limit: input.limit,
      });
      return {
        success: true as const,
        query: input.query,
        count: messages.length,
        messages,
      };
    } catch (error) {
      return {
        success: false as const,
        error:
          error instanceof Error
            ? error.message
            : "Could not search Outlook mail.",
      };
    }
  },
});
