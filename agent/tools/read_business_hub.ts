import { defineTool } from "eve/tools";
import { z } from "zod";

import { loadBusinessHub } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";

import { requirePrincipalUser } from "#lib/principal.js";

export default defineTool({
  description:
    "Read one Businesses hub workspace with members, setup checklist, " +
    "obligations, registries, accounts, and chats.",
  inputSchema: z.object({
    businessId: z.string().min(1),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error" as const, error: "No signed-in user.", hub: null };
    }
    try {
      const hub = await withUserDb(auth.userId, async () =>
        loadBusinessHub(input.businessId.trim()),
      );
      if (!hub) {
        return { status: "error" as const, error: "Business hub not found.", hub: null };
      }
      return { status: "ok" as const, hub };
    } catch (cause) {
      return {
        status: "error" as const,
        error: cause instanceof Error ? cause.message : "Could not read business hub.",
        hub: null,
      };
    }
  },
});
