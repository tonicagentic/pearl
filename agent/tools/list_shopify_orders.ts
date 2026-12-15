import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listShopifyOrders } from "@/lib/agent/shopify-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description: "List recent orders from the user's connected Shopify store.",
  inputSchema: z.object({
    status: z.enum(["open", "closed", "cancelled", "any"]).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  async execute(input, ctx) {
    const auth = await resolveVaultToolCredentials(
      "shopify",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const orders = await listShopifyOrders(
        auth.fields.shopDomain!,
        auth.fields.accessToken!,
        { status: input.status, limit: input.limit },
      );
      return { status: "ok", orders };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list Shopify orders.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  const connected = await userHasVaultCredential(
    "shopify",
    ctx.session.auth.current,
  );
  return connected ? tool : null;
});
