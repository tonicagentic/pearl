import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { createOutlookDraft } from "@/lib/connections/outlook-api";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

export default defineTool({
  deferred: true,
  approval: always(),
  description:
    "Create an Outlook draft (does not send). Requires the Outlook connection. " +
    "Sending mail must go through a separate approved send step.",
  inputSchema: z.object({
    to: z.string().min(1).max(500),
    subject: z.string().min(1).max(200),
    body: z.string().min(1).max(20_000),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("create_outlook_draft");
    }
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { success: false as const, error: auth.error };
    }
    try {
      const draft = await createOutlookDraft({
        userId: auth.userId,
        to: input.to,
        subject: input.subject,
        body: input.body,
      });
      return {
        success: true as const,
        draftId: draft.id,
        subject: draft.subject,
        webLink: draft.webLink,
        note: "Draft created. It was not sent.",
      };
    } catch (error) {
      return {
        success: false as const,
        error:
          error instanceof Error
            ? error.message
            : "Could not create Outlook draft.",
      };
    }
  },
});
