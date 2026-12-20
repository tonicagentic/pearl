import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { connectionTokenParams } from "@/lib/connections/oauth-scopes";
import { CONNECTION_READONLY_ALLOWLISTS } from "../lib/connection-allowlists.js";
import { integrationAllowed } from "../lib/gate-integration.js";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.js";

// Legacy Workspace MCP for Drive. Pearl now uses first-party Drive REST tools
// (agent/tools/list_drive_files.ts, read_drive_file.ts, transcribe_drive_audio.ts) backed by a standard
// Google OAuth connector. Only mount the preview MCP when explicitly opted in.
export default defineDynamic(async (ctx) => {
  const connector = process.env.DRIVE_CONNECTOR?.trim();
  if (
    process.env.DRIVE_MCP_ENABLED !== "1" ||
    !connector ||
    !isBetterAuthUserPrincipal(ctx.session.auth.current) ||
    !(await integrationAllowed(ctx, "drive"))
  ) {
    return null;
  }

  return defineMcpClientConnection({
    url: "https://drivemcp.googleapis.com/mcp/v1",
    description:
      "Read the signed-in user's Google Drive: search files, read content and metadata, list recent files.",
    instanceKey: `drive:${connector}:readonly`,
    auth: connect({
      connector,
      autoProvision: false,
      tokenParams: connectionTokenParams("drive"),
    }),
    tools: { allow: [...CONNECTION_READONLY_ALLOWLISTS.drive] },
  });
});
