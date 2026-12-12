import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { writePrefixApproval } from "../lib/connection-approval.js";
import { integrationAllowed } from "../lib/gate-integration.js";
import { toolSurfaceEnabled } from "../lib/lane-state.js";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.js";

const DEFAULT_NOTION_MCP_URL = "https://mcp.notion.com/mcp";

export default defineDynamic(async (ctx) => {
  const connector = process.env.NOTION_CONNECTOR?.trim();
  if (
    !connector ||
    !toolSurfaceEnabled() ||
    !isBetterAuthUserPrincipal(ctx.session.auth.current) ||
    !(await integrationAllowed(ctx, "notion"))
  ) {
    return null;
  }

  return defineMcpClientConnection({
    url: process.env.NOTION_MCP_URL?.trim() || DEFAULT_NOTION_MCP_URL,
    description:
      "The signed-in user's Notion workspace: search pages, databases, and comments, read full pages, and create or update content (writes require user approval).",
    instanceKey: `notion:${connector}`,
    auth: connect({
      connector,
      autoProvision: false,
    }),
    approval: writePrefixApproval(),
  });
});
