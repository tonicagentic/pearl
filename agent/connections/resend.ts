import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { writePrefixApproval } from "../lib/connection-approval.js";
import { integrationAllowed } from "../lib/gate-integration.js";
import { toolSurfaceEnabled } from "../lib/lane-state.js";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.js";

const DEFAULT_RESEND_MCP_URL = "https://mcp.resend.com/mcp";

export default defineDynamic(async (ctx) => {
  const connector = process.env.RESEND_CONNECTOR?.trim();
  if (
    !connector ||
    !toolSurfaceEnabled() ||
    !isBetterAuthUserPrincipal(ctx.session.auth.current) ||
    !(await integrationAllowed(ctx, "resend"))
  ) {
    return null;
  }

  return defineMcpClientConnection({
    url: process.env.RESEND_MCP_URL?.trim() || DEFAULT_RESEND_MCP_URL,
    description:
      "The signed-in user's Resend account: inspect domains, audiences, contacts, and sent email status. Sending emails or broadcasts always requires user approval.",
    instanceKey: `resend:${connector}`,
    auth: connect({
      connector,
      autoProvision: false,
    }),
    approval: writePrefixApproval(),
  });
});
