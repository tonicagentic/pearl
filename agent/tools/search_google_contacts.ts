import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { searchGoogleContacts } from "@/lib/agent/google-workspace-api";
import { gatedToolExport } from "#lib/gated-tool.js";
import { resolveConnectionToolToken } from "../lib/oauth-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Search the signed-in user's Google Contacts by name, email address, or phone number (read-only).",
  inputSchema: z.object({
    query: z.string().min(1).describe("Name, email, or phone number to search."),
    pageSize: z.number().int().min(1).max(30).nullish(),
  }),
  async execute(input, ctx) {
    const auth = await resolveConnectionToolToken(
      "google-contacts",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const contacts = await searchGoogleContacts(
        auth.token,
        input.query,
        input.pageSize ?? 20,
      );
      return { status: "ok", contacts };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not search Google Contacts.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (!process.env.GOOGLE_CONTACTS_CONNECTOR?.trim()) return null;
  return gatedToolExport("google-contacts", tool)(ctx);
});
