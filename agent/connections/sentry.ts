import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { writePrefixApproval } from "../lib/connection-approval.js";
import { integrationAllowed } from "../lib/gate-integration.js";
import { toolSurfaceEnabled } from "../lib/lane-state.js";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.js";

const DEFAULT_SENTRY_MCP_URL = "https://mcp.sentry.dev/mcp";

export default defineDynamic(async (ctx) => {
  const connector = process.env.SENTRY_CONNECTOR?.trim();
  if (
    !connector ||
    !toolSurfaceEnabled() ||
    !isBetterAuthUserPrincipal(ctx.session.auth.current) ||
    !(await integrationAllowed(ctx, "sentry"))
  ) {
    return null;
  }

  return defineMcpClientConnection({
    url: process.env.SENTRY_MCP_URL?.trim() || DEFAULT_SENTRY_MCP_URL,
    description:
      "The signed-in user's Sentry account: inspect organizations, projects, releases, unresolved error issues, and stack traces. Mutating issues or alerts requires user approval.",
    instanceKey: `sentry:${connector}`,
    auth: connect({
      connector,
      autoProvision: false,
    }),
    approval: writePrefixApproval(),
  });
});
