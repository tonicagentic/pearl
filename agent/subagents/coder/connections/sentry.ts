import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { writePrefixApproval } from "../../../lib/connection-approval.js";
import { isBetterAuthUserPrincipal } from "../../../lib/user-connection.js";

const DEFAULT_SENTRY_MCP_URL = "https://mcp.sentry.dev/mcp";

export default defineDynamic((ctx) => {
  const connector = process.env.SENTRY_CONNECTOR?.trim();
  if (!connector || !isBetterAuthUserPrincipal(ctx.session.auth.current)) {
    return null;
  }

  return defineMcpClientConnection({
    url: process.env.SENTRY_MCP_URL?.trim() || DEFAULT_SENTRY_MCP_URL,
    description:
      "The signed-in user's Sentry account: inspect error issues, stack traces, releases, and traces. Updating or resolving issues requires user approval.",
    instanceKey: `coder-sentry:${connector}`,
    auth: connect({
      connector,
      autoProvision: false,
    }),
    approval: writePrefixApproval(),
  });
});
