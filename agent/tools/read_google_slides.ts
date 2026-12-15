import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { readGoogleSlides } from "@/lib/agent/google-workspace-api";
import { gatedToolExport } from "#lib/gated-tool.js";
import { resolveConnectionToolToken } from "../lib/oauth-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Read slide text and structure from a Google Slides presentation by ID.",
  inputSchema: z.object({
    presentationId: z
      .string()
      .min(1)
      .describe("The Google Slides presentation ID."),
  }),
  async execute(input, ctx) {
    const auth = await resolveConnectionToolToken(
      "slides",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const deck = await readGoogleSlides(auth.token, input.presentationId);
      return { status: "ok", ...deck };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not read Google Slides presentation.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (!process.env.GOOGLE_SLIDES_CONNECTOR?.trim()) return null;
  return gatedToolExport("slides", tool)(ctx);
});
