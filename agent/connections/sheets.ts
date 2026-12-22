import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import {
  CONNECTION_SHEETS_ALLOWLIST,
  CONNECTION_WRITE_TOOLS,
} from "../lib/connection-allowlists.js";
import { writeToolApproval } from "../lib/connection-approval.js";
import { integrationAllowed } from "../lib/gate-integration.js";
import { toolSurfaceEnabled } from "../lib/lane-state.js";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.js";
import { connectionTokenParams } from "@/lib/connections/oauth-scopes";
import {
  listGoogleAccounts,
  resolveGoogleAccountToken,
} from "@/lib/google/accounts";
import { gmailConnectionSlug } from "@/lib/mail/subjects";

const DEFAULT_SHEETS_MCP_URL = "https://sheetsmcp.googleapis.com/mcp/v1";

export default defineDynamic(async (ctx) => {
  const connector =
    process.env.GOOGLE_WORKSPACE_CONNECTOR?.trim() ||
    process.env.SHEETS_CONNECTOR?.trim();
  if (
    !connector ||
    !toolSurfaceEnabled() ||
    !isBetterAuthUserPrincipal(ctx.session.auth.current) ||
    !(await integrationAllowed(ctx, "sheets"))
  ) {
    return null;
  }

  const userId = ctx.session.auth.current?.principalId;
  if (!userId) return null;
  const accounts = await listGoogleAccounts(userId);
  if (accounts.length === 0) {
    // Legacy grant: preserve the old principal-keyed Sheets connection.
    return defineMcpClientConnection({
      url: process.env.SHEETS_MCP_URL?.trim() || DEFAULT_SHEETS_MCP_URL,
      description:
        "The signed-in user's legacy Google Sheets connection. Reconnect Google in Settings to use multiple accounts.",
      instanceKey: `sheets:${connector}`,
      auth: connect({
        connector: process.env.SHEETS_CONNECTOR?.trim() || connector,
        autoProvision: false,
        tokenParams: connectionTokenParams("sheets"),
      }),
      tools: { allow: [...CONNECTION_SHEETS_ALLOWLIST] },
      approval: writeToolApproval(CONNECTION_WRITE_TOOLS.sheets),
    });
  }

  const definitions: Record<
    string,
    ReturnType<typeof defineMcpClientConnection>
  > = {};
  for (const account of accounts) {
    try {
      const { token } = await resolveGoogleAccountToken(
        "sheets",
        userId,
        account.id,
        { forceRefresh: true },
      );
      const slug = gmailConnectionSlug(account).replace(/^gmail_/, "sheets_");
      definitions[slug] = defineMcpClientConnection({
        url: process.env.SHEETS_MCP_URL?.trim() || DEFAULT_SHEETS_MCP_URL,
        description: `Google Sheets for ${account.nickname?.trim() || account.emailLabel || "this Google account"}: read and update spreadsheets (writes need approval).`,
        instanceKey: `sheets:${account.id}`,
        headers: { authorization: `Bearer ${token}` },
        tools: { allow: [...CONNECTION_SHEETS_ALLOWLIST] },
        approval: writeToolApproval(CONNECTION_WRITE_TOOLS.sheets),
      });
    } catch {
      // Other connected accounts remain available if one grant needs refresh.
    }
  }
  return Object.keys(definitions).length > 0 ? definitions : null;
});
