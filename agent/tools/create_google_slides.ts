import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { createGoogleSlides } from "@/lib/agent/google-workspace-api";
import { gatedToolExport } from "#lib/gated-tool.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";
import { resolveConnectionToolToken } from "../lib/oauth-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Create a new Google Slides presentation. Always asks for user approval first.",
  inputSchema: z.object({
    accountId: z
      .string()
      .nullish()
      .describe(
        "Google account id from list_google_accounts. Required when more than one Google account is connected; omit when there is only one.",
      ),
    title: z.string().min(1).max(300).describe("Presentation title."),
  }),
  approval: {
    request: always(),
    prompt: ({ input }) =>
      `Create Google Slides presentation "${input.title}"?`,
  },
  async execute(input, ctx) {
    if (isPlanMode()) return planModeBlocked("create_google_slides");
    const auth = await resolveConnectionToolToken(
      "slides",
      ctx.session.auth.current,
      { accountId: input.accountId },
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const deck = await createGoogleSlides(auth.token, { title: input.title });
      return { status: "ok", ...deck };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not create Google Slides presentation.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (
    !process.env.GOOGLE_WORKSPACE_CONNECTOR?.trim() &&
    !process.env.GOOGLE_SLIDES_CONNECTOR?.trim()
  ) return null;
  return gatedToolExport("slides", tool)(ctx);
});
