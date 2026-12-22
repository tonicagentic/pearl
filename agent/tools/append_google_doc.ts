import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { appendGoogleDoc } from "@/lib/agent/google-workspace-api";
import { gatedToolExport } from "#lib/gated-tool.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";
import { resolveConnectionToolToken } from "../lib/oauth-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Append text to the end of an existing Google Doc. Always asks for user approval first.",
  inputSchema: z.object({
    accountId: z
      .string()
      .nullish()
      .describe(
        "Google account id from list_google_accounts. Required when more than one Google account is connected; omit when there is only one.",
      ),
    documentId: z.string().min(1).describe("Google Docs document ID."),
    text: z.string().min(1).describe("Plain text to append."),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) =>
      `Append ${input.text.length} chars to Google Doc ${input.documentId}?`,
  },
  async execute(input, ctx) {
    if (isPlanMode()) return planModeBlocked("append_google_doc");
    const auth = await resolveConnectionToolToken(
      "docs",
      ctx.session.auth.current,
      { accountId: input.accountId },
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const result = await appendGoogleDoc(auth.token, {
        documentId: input.documentId,
        text: input.text,
      });
      return { status: "ok", ...result };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not append to Google Doc.",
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
