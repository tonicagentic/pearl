import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { getCalendarEvent } from "@/lib/agent/calendar-api";
import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { connectedToolExport } from "../lib/connected-tools.ts";
import { resolveCalendarToolToken } from "../lib/calendar-tool-helpers.js";

const tool = defineTool({
  description:
    "Read full details for a single Google Calendar event by eventId.",
  inputSchema: z.object({
    accountId: z
      .string()
      .nullish()
      .describe(
        "Google account id from list_google_accounts. Required when more than one Google account is connected; omit when there is only one.",
      ),
    calendarId: z.string().nullish(),
    eventId: z.string().min(1),
  }),
  async execute(input, ctx) {
    const auth = await resolveCalendarToolToken(
      ctx.session.auth.current,
      input.accountId,
    );
    if (!auth.ok) return buildNotConnectedToolResult("calendar", auth.error);
    try {
      const event = await getCalendarEvent(auth.token, {
        calendarId: input.calendarId,
        eventId: input.eventId,
      });
      return { status: "ok", event };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not read calendar event.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (
    !process.env.GOOGLE_WORKSPACE_CONNECTOR?.trim() &&
    !process.env.CALENDAR_CONNECTOR?.trim()
  ) return null;
  return connectedToolExport("calendar", tool)(ctx);
});
