import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { writePrefixApproval } from "../lib/connection-approval.js";
import { integrationAllowed } from "../lib/gate-integration.js";
import { toolSurfaceEnabled } from "../lib/lane-state.js";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.js";

const DEFAULT_STRIPE_MCP_URL = "https://mcp.stripe.com";

export default defineDynamic(async (ctx) => {
  const connector = process.env.STRIPE_CONNECTOR?.trim();
  if (
    !connector ||
    !toolSurfaceEnabled() ||
    !isBetterAuthUserPrincipal(ctx.session.auth.current) ||
    !(await integrationAllowed(ctx, "stripe"))
  ) {
    return null;
  }

  return defineMcpClientConnection({
    url: process.env.STRIPE_MCP_URL?.trim() || DEFAULT_STRIPE_MCP_URL,
    description:
      "The signed-in user's Stripe account: inspect customers, balances, invoices, products, and subscriptions. Creating, updating, or refunding anything requires user approval.",
    instanceKey: `stripe:${connector}`,
    auth: connect({
      connector,
      autoProvision: false,
    }),
    approval: writePrefixApproval(),
  });
});
