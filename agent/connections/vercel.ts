import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { codeConnection, privateIntegrationSession } from "../lib/code-connection.ts";
import { CONNECTION_READONLY_ALLOWLISTS } from "../lib/connection-allowlists.ts";
import { integrationAllowed } from "../lib/gate-integration.ts";
import { toolsAvailable } from "../lib/lane-state.ts";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.ts";
import { vercelShipConnection } from "../lib/coder/connections/vercel.ts";

// VERCEL_CONNECTOR is the Vercel Connect UID for the hosted Vercel MCP
// OAuth connector. Create with:
//   vercel connect create vercel --name vercel
// (or mcp.vercel.com with the MCP connection method). Scope follows the
// signed-in user's Vercel account; do not pin a team or project.
export default defineDynamic(async (ctx) => {
  const connector = process.env.VERCEL_CONNECTOR?.trim();
  if (
    !connector ||
    !toolsAvailable() ||
    !isBetterAuthUserPrincipal(ctx.session.auth.current) ||
    !(await integrationAllowed(ctx, "vercel"))
  ) {
    return null;
  }

  if (privateIntegrationSession(ctx, "vercel")) {
    const connection = vercelShipConnection(ctx);
    return connection && codeConnection("vercel", connection, privateIntegrationSession);
  }

  return defineMcpClientConnection({
    url: "https://mcp.vercel.com",
    description:
      "Read the signed-in user's Vercel teams, projects, and deployment " +
      "metadata; no logs or changes. If the user names a team, project, or " +
      "repo, query that scope first (pass teamId or slug). Only do a full " +
      "inventory when they explicitly ask for all projects. For inventories, " +
      "call list_teams first, then list_projects for the personal account and " +
      "each returned team, following each page. One list_projects call is " +
      "only one team. To add another team on the same grant, call " +
      "authorize_team_access with that team's id or slug " +
      "(authorize_team_sso when SSO is required), show the returned link, " +
      "then list_teams again after they approve. Do not send them through " +
      "Settings → Update to add a team — that screen replaces the grant " +
      "with one team.",
    instanceKey: `vercel:${connector}:readonly`,
    auth: connect({ connector, autoProvision: false }),
    tools: { allow: [...CONNECTION_READONLY_ALLOWLISTS.vercel] },
  });
});
