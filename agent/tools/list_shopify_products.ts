import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listShopifyProducts } from "@/lib/agent/shopify-api";
import {
  resolveVaultToolCredentials,
  userHasVaultCredential,
} from "../lib/vault-tool-helpers.js";

const tool = defineTool({
  deferred: true,
  description:
    "List products and inventory levels from the user's connected Shopify store.",
  inputSchema: z.object({
    limit: z.number().int().min(1).max(50).optional(),
  }),
  async execute(input, ctx) {
    const auth = await resolveVaultToolCredentials(
      "shopify",
      ctx.session.auth.current,
    );
    if (!auth.ok) return { status: "error", error: auth.error };
    try {
      const products = await listShopifyProducts(
        auth.fields.shopDomain!,
        auth.fields.accessToken!,
        input.limit,
      );
      return { status: "ok", products };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list Shopify products.",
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
