import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { writePrefixApproval } from "../../../lib/connection-approval.js";
import { isBetterAuthUserPrincipal } from "../../../lib/user-connection.js";

const DEFAULT_POSTHOG_MCP_URL = "https://mcp.posthog.com/mcp";

export default defineDynamic((ctx) => {
  const connector = process.env.POSTHOG_CONNECTOR?.trim();
  if (!connector || !isBetterAuthUserPrincipal(ctx.session.auth.current)) {
    return null;
  }

  return defineMcpClientConnection({
    url: process.env.POSTHOG_MCP_URL?.trim() || DEFAULT_POSTHOG_MCP_URL,
    description:
      "The signed-in user's PostHog account: inspect projects, insights, dashboards, feature flags, and error tracking. Creating or editing flags requires user approval.",
    instanceKey: `coder-posthog:${connector}`,
    auth: connect({
      connector,
      autoProvision: false,
    }),
    approval: writePrefixApproval(),
  });
});
