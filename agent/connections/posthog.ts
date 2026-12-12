import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { writePrefixApproval } from "../lib/connection-approval.js";
import { integrationAllowed } from "../lib/gate-integration.js";
import { toolSurfaceEnabled } from "../lib/lane-state.js";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.js";

const DEFAULT_POSTHOG_MCP_URL = "https://mcp.posthog.com/mcp";

export default defineDynamic(async (ctx) => {
  const connector = process.env.POSTHOG_CONNECTOR?.trim();
  if (
    !connector ||
    !toolSurfaceEnabled() ||
    !isBetterAuthUserPrincipal(ctx.session.auth.current) ||
    !(await integrationAllowed(ctx, "posthog"))
  ) {
    return null;
  }

  return defineMcpClientConnection({
    url: process.env.POSTHOG_MCP_URL?.trim() || DEFAULT_POSTHOG_MCP_URL,
    description:
      "The signed-in user's PostHog account: inspect projects, dashboards, insights, funnels, experiments, and feature flags. Creating or editing flags or insights requires user approval.",
    instanceKey: `posthog:${connector}`,
    auth: connect({
      connector,
      autoProvision: false,
    }),
    approval: writePrefixApproval(),
  });
});
