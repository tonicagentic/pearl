import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { searchTicketmasterEvents } from "@/lib/agent/ticketmaster-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "Search live concerts, sports, and shows via the Ticketmaster Discovery API (dates, venues, and price ranges).",
  inputSchema: z.object({
    keyword: z.string().optional().describe("Artist, team, or event name."),
    city: z.string().optional().describe("City name (e.g. San Francisco)."),
    startDateTime: z
      .string()
      .optional()
      .describe("Optional ISO-8601 start filter (YYYY-MM-DDTHH:mm:ssZ)."),
    size: z.number().int().min(1).max(25).optional(),
  }),
  async execute(input, ctx) {
    let apiKey = process.env.TICKETMASTER_API_KEY?.trim() || "";
    if (!apiKey) {
      const auth = await resolveVaultToolCredentials(
        "ticketmaster",
        ctx.session.auth.current,
      );
      if (!auth.ok) return { status: "error", error: auth.error };
      apiKey = auth.fields.apiKey ?? "";
    }
    try {
      const events = await searchTicketmasterEvents(apiKey, {
        keyword: input.keyword,
        city: input.city,
        startDateTime: input.startDateTime,
        size: input.size,
      });
      return { status: "ok", events };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not search Ticketmaster events.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (process.env.TICKETMASTER_API_KEY?.trim()) return tool;
  const connected = await userHasVaultCredential(
    "ticketmaster",
    ctx.session.auth.current,
  );
  return connected ? tool : null;
});
