import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { createGmailDraft } from "@/lib/agent/gmail-api";
import { connectedToolExport, gmailConnectionFailure } from "../lib/connected-tools.ts";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";
import { resolveGmailToken } from "../lib/gmail-tool-helpers.js";
import { assertWorkIntegration, workProfile } from "../lib/work-mode.ts";

const tool = defineTool({
  description:
    "Create a Gmail draft in a connected mailbox. Does not send. Pass accountId " +
    "when multiple mailboxes are connected.",
  label: {
    start: () => "Creating a draft",
    complete: () => "Created a draft",
  },
  inputSchema: z.object({
    accountId: z.string().nullish(),
    to: z.string().min(1),
    cc: z.string().nullish(),
    bcc: z.string().nullish(),
    subject: z.string().min(1).max(998),
    body: z.string().min(1),
    threadId: z.string().nullish(),
    inReplyTo: z.string().nullish(),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) return planModeBlocked("create_gmail_draft");
    if (workProfile.get()?.inline) await assertWorkIntegration(ctx, "gmail");
    const auth = await resolveGmailToken(
      ctx.session.auth.current,
      input.accountId,
    );
    if (!auth.ok) return gmailConnectionFailure(auth.error);
    try {
      const draft = await createGmailDraft(auth.token, input);
      return {
        status: "ok",
        accountId: input.accountId ?? null,
        email: auth.emailLabel,
        draft,
      };
    } catch (cause) {
      return {
        status: "error",
        error: cause instanceof Error ? cause.message : "Create draft failed.",
      };
    }
  },
});

export default defineDynamic(connectedToolExport("gmail", tool, { write: true }));
