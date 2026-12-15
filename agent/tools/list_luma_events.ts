import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listLumaEvents } from "@/lib/agent/luma-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description: "List upcoming or recent events on the user's connected Luma calendar.",
  inputSchema: z.object({
    after: z
      .string()
      .optional()
      .describe("Optional ISO-8601 date filter (events starting after this time)."),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  async execute(input, ctx) {
    const auth = await resolveVaultToolCredentials(
      "luma",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const events = await listLumaEvents(auth.fields.apiKey!, {
        after: input.after,
        limit: input.limit,
      });
      return { status: "ok", events };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error ? cause.message : "Could not list Luma events.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  const connected = await userHasVaultCredential("luma", ctx.session.auth.current);
  return connected ? tool : null;
});
