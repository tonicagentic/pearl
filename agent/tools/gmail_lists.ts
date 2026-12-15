import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listGmailDrafts, listGmailLabels } from "@/lib/agent/gmail-api";
import { connectedToolAllowed, gmailConnectionFailure } from "../lib/connected-tools.ts";
import { resolveGmailToken } from "../lib/gmail-tool-helpers.ts";

const accountId = z.string().nullish().describe("From list_mail_accounts if multiple mailboxes are connected.");

const tools = {
  list_gmail_labels: defineTool({
    deferred: true,
    description: "List system and user Gmail labels in a connected mailbox.",
    inputSchema: z.object({ accountId }),
    async execute(input, ctx) {
      const auth = await resolveGmailToken(ctx.session.auth.current, input.accountId);
      if (!auth.ok) return gmailConnectionFailure(auth.error);
      const labels = await listGmailLabels(auth.token);
      return {
        status: "ok",
        email: auth.emailLabel,
        accountId: input.accountId ?? null,
        labels: labels.slice(0, 100),
        truncated: labels.length > 100,
      };
    },
  }),
  list_gmail_drafts: defineTool({
    deferred: true,
    description: "List Gmail draft summaries without creating or sending anything. Use get_gmail_message with a message ID for the body.",
    inputSchema: z.object({ accountId, pageSize: z.number().int().min(1).max(20).nullish() }),
    async execute(input, ctx) {
      const auth = await resolveGmailToken(ctx.session.auth.current, input.accountId);
      if (!auth.ok) return gmailConnectionFailure(auth.error);
      const drafts = await listGmailDrafts(auth.token, input.pageSize ?? 10);
      return {
        status: "ok",
        accountId: input.accountId ?? null,
        email: auth.emailLabel,
        drafts: drafts.map(({ id, message }) => ({
          id,
          message: message && {
            id: message.id,
            threadId: message.threadId,
            to: message.to?.slice(0, 300),
            subject: message.subject?.slice(0, 300),
            snippet: message.snippet?.slice(0, 300),
          },
        })),
      };
    },
  }),
};

export default defineDynamic(async (ctx) =>
  await connectedToolAllowed(ctx, "gmail") ? tools : null,
);
