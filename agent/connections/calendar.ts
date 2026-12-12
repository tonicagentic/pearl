import { connect } from "@vercel/connect/eve";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";

import { CONNECTION_READONLY_ALLOWLISTS } from "../lib/connection-allowlists.js";
import { integrationAllowed } from "../lib/gate-integration.js";
import { toolSurfaceEnabled } from "../lib/lane-state.js";
import { isBetterAuthUserPrincipal } from "../lib/user-connection.js";

// Legacy Workspace MCP for Calendar. Pearl now uses first-party Calendar REST
// tools (agent/tools/list_calendars.ts, list_calendar_events.ts,
// get_calendar_event.ts, create_calendar_event.ts) backed by a standard Google
// OAuth connector. Only mount the preview MCP when explicitly opted in.
export default defineDynamic(async (ctx) => {
  const connector = process.env.CALENDAR_CONNECTOR?.trim();
  if (
    process.env.CALENDAR_MCP_ENABLED !== "1" ||
    !connector ||
    !toolSurfaceEnabled() ||
    !isBetterAuthUserPrincipal(ctx.session.auth.current) ||
    !(await integrationAllowed(ctx, "calendar"))
  ) {
    return null;
  }

  return defineMcpClientConnection({
    url: "https://calendarmcp.googleapis.com/mcp/v1",
    description:
      "Read the signed-in user's Google Calendar: list calendars, search and read events, suggest times.",
    instanceKey: `calendar:${connector}:readonly`,
    auth: connect({ connector, autoProvision: false }),
    tools: { allow: [...CONNECTION_READONLY_ALLOWLISTS.calendar] },
  });
});
