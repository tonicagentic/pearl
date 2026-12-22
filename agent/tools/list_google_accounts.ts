import { defineTool } from "eve/tools";
import { z } from "zod";

import { listGoogleAccountSummaries } from "@/lib/google/accounts";
import { getQuickConnectionPrompt } from "@/lib/chat/connection-prompt";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.js";

export default defineTool({
  deferred: true,
  description:
    "List connected Google accounts and their accountId values. Use the chosen accountId with Calendar, Drive, Docs, Slides, Contacts, and Gmail tools when more than one account is connected.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const principal = ctx.session.auth.current;
    if (
      !principal?.principalId ||
      !isBetterAuthUserPrincipal(principal)
    ) {
      return {
        status: "error",
        error: "Sign in with a personal account to list connected Google accounts.",
      };
    }

    try {
      const rows = await listGoogleAccountSummaries(principal.principalId);
      return {
        status: "ok",
        accounts: rows.map(
          ({ id, emailLabel, nickname, status, detail, legacyConnectionIds }) => ({
            accountId: id,
            email: emailLabel,
            nickname,
            status,
            detail,
            legacyConnectionIds,
          }),
        ),
        ...(rows.length === 0
          ? { connect: getQuickConnectionPrompt("gmail") }
          : {}),
      };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list Google accounts.",
      };
    }
  },
});
