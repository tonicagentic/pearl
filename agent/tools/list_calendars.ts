import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listCalendars } from "@/lib/agent/calendar-api";
import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { connectedToolExport } from "../lib/connected-tools.ts";
import { resolveCalendarToolToken } from "../lib/calendar-tool-helpers.js";

const tool = defineTool({
  description: "List the signed-in user's Google Calendars.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const auth = await resolveCalendarToolToken(ctx.session.auth.current);
    if (!auth.ok) return buildNotConnectedToolResult("calendar", auth.error);
    try {
      const calendars = await listCalendars(auth.token);
      return { status: "ok", calendars };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error ? cause.message : "Could not list calendars.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (!process.env.CALENDAR_CONNECTOR?.trim()) return null;
  return connectedToolExport("calendar", tool)(ctx);
});
