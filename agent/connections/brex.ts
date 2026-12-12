import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { writePrefixApproval } from "../lib/connection-approval.js";
import { integrationAllowed } from "../lib/gate-integration.js";
import { toolSurfaceEnabled } from "../lib/lane-state.js";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.js";

const DEFAULT_BREX_MCP_URL = "https://api.brex.com/mcp";

export default defineDynamic(async (ctx) => {
  const connector = process.env.BREX_CONNECTOR?.trim();
  if (
    !connector ||
    !toolSurfaceEnabled() ||
    !isBetterAuthUserPrincipal(ctx.session.auth.current) ||
    !(await integrationAllowed(ctx, "brex"))
  ) {
    return null;
  }

  return defineMcpClientConnection({
    url: process.env.BREX_MCP_URL?.trim() || DEFAULT_BREX_MCP_URL,
    description:
      "The signed-in user's Brex account: inspect cash accounts, cards, expenses, and budgets. Transfers, payments, or card changes require user approval.",
    instanceKey: `brex:${connector}`,
    auth: connect({
      connector,
      autoProvision: false,
    }),
    approval: writePrefixApproval(),
  });
});
