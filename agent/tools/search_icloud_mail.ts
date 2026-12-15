import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { searchICloudMail } from "@/lib/agent/icloud-mail-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Search recent messages in the user's connected iCloud Mail inbox (read-only IMAP).",
  inputSchema: z.object({
    query: z
      .string()
      .optional()
      .describe("Optional text to search for in iCloud Mail inbox."),
    limit: z.number().int().min(1).max(25).optional(),
  }),
  async execute(input, ctx) {
    const auth = await resolveVaultToolCredentials(
      "icloud-mail",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const messages = await searchICloudMail(
        auth.fields.appleId!,
        auth.fields.appPassword!,
        { query: input.query, limit: input.limit },
      );
      return { status: "ok", messages };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not search iCloud Mail.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  const connected = await userHasVaultCredential(
    "icloud-mail",
    ctx.session.auth.current,
  );
  return connected ? tool : null;
});
