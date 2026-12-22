import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { getGmailMailboxStats } from "@/lib/agent/gmail-api";
import { connectedToolExport, gmailConnectionFailure } from "../lib/connected-tools.ts";
import { resolveGmailToken } from "../lib/gmail-tool-helpers.ts";

const tool = defineTool({
  description:
    "Read Gmail mailbox counters for unread messages/threads. Use this for exact unread counts; search_gmail_threads returns thread search matches, not message totals.",
  label: {
    start: () => "Checking unread counts",
    complete: () => "Checked unread counts",
  },
  inputSchema: z.object({
    accountId: z.string().nullish(),
  }),
  async execute(input, ctx) {
    const auth = await resolveGmailToken(
      ctx.session.auth.current,
      input.accountId,
    );
    if (!auth.ok) return gmailConnectionFailure(auth.error);
    try {
      const stats = await getGmailMailboxStats(auth.token);
      return {
        status: "ok",
        accountId: input.accountId ?? null,
        email: auth.emailLabel,
        stats,
      };
    } catch (cause) {
      return {
        status: "error",
        error: cause instanceof Error ? cause.message : "Mailbox stats failed.",
      };
    }
  },
});

export default defineDynamic(connectedToolExport("gmail", tool));
