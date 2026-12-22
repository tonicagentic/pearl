import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { readGoogleDoc } from "@/lib/agent/google-workspace-api";
import { gatedToolExport } from "#lib/gated-tool.js";
import { resolveConnectionToolToken } from "../lib/oauth-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Read the title and plain-text content of a Google Doc by document ID.",
  inputSchema: z.object({
    accountId: z
      .string()
      .nullish()
      .describe(
        "Google account id from list_google_accounts. Required when more than one Google account is connected; omit when there is only one.",
      ),
    documentId: z.string().min(1).describe("The Google Docs document ID."),
  }),
  async execute(input, ctx) {
    const auth = await resolveConnectionToolToken(
      "docs",
      ctx.session.auth.current,
      { accountId: input.accountId },
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const doc = await readGoogleDoc(auth.token, input.documentId);
      return { status: "ok", ...doc };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not read Google Doc.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (
    !process.env.GOOGLE_WORKSPACE_CONNECTOR?.trim() &&
    !process.env.GOOGLE_DOCS_CONNECTOR?.trim()
  ) return null;
  return gatedToolExport("docs", tool)(ctx);
});
