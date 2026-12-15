import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listLumaGuests } from "@/lib/agent/luma-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description: "List guests and RSVP statuses for a Luma event.",
  inputSchema: z.object({
    eventApiId: z.string().min(1).describe("Luma event API ID (e.g. evt-...)."),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  async execute(input, ctx) {
    const auth = await resolveVaultToolCredentials(
      "luma",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const guests = await listLumaGuests(
        auth.fields.apiKey!,
        input.eventApiId,
        input.limit,
      );
      return { status: "ok", guests };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error ? cause.message : "Could not list Luma guests.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  const connected = await userHasVaultCredential("luma", ctx.session.auth.current);
  return connected ? tool : null;
});
