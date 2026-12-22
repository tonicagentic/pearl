import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { createGoogleDoc } from "@/lib/agent/google-workspace-api";
import { gatedToolExport } from "#lib/gated-tool.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";
import { resolveConnectionToolToken } from "../lib/oauth-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Create a new Google Doc in the signed-in user's account. Always asks for user approval first.",
  inputSchema: z.object({
    accountId: z
      .string()
      .nullish()
      .describe(
        "Google account id from list_google_accounts. Required when more than one Google account is connected; omit when there is only one.",
      ),
    title: z.string().min(1).max(300).describe("Document title."),
    initialText: z
      .string()
      .nullish()
      .describe("Optional initial plain text to insert into the document."),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) =>
      `Create Google Doc "${input.title}"?` +
      (input.initialText
        ? `\nInitial text (${input.initialText.length} chars)`
        : ""),
  },
  async execute(input, ctx) {
    if (isPlanMode()) return planModeBlocked("create_google_doc");
    const auth = await resolveConnectionToolToken(
      "docs",
      ctx.session.auth.current,
      { accountId: input.accountId },
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const doc = await createGoogleDoc(auth.token, {
        title: input.title,
        initialText: input.initialText,
      });
      return { status: "ok", ...doc };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not create Google Doc.",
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
