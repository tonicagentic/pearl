import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { listCalendarEvents } from "@/lib/agent/calendar-api";
import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { connectedToolExport } from "../lib/connected-tools.ts";
import { resolveCalendarToolToken } from "../lib/calendar-tool-helpers.js";

const tool = defineTool({
  description:
    "List or search events in the signed-in user's Google Calendar. " +
    "Pass ISO-8601 timeMin/timeMax to scope the window. Defaults to the primary calendar.",
  label: {
    start: () => "Checking your calendar",
    complete: () => "Checked your calendar",
  },
  inputSchema: z.object({
    accountId: z
      .string()
      .nullish()
      .describe(
        "Google account id from list_google_accounts. Required when more than one Google account is connected; omit when there is only one.",
      ),
    calendarId: z.string().nullish(),
    timeMin: z.string().nullish(),
    timeMax: z.string().nullish(),
    query: z.string().nullish(),
    maxResults: z.number().int().min(1).max(50).nullish(),
  }),
  async execute(input, ctx) {
    const auth = await resolveCalendarToolToken(
      ctx.session.auth.current,
      input.accountId,
    );
    if (!auth.ok) return buildNotConnectedToolResult("calendar", auth.error);
    try {
      const events = await listCalendarEvents(auth.token, {
        calendarId: input.calendarId,
        timeMin: input.timeMin,
        timeMax: input.timeMax,
        query: input.query,
        maxResults: input.maxResults,
      });
      return { status: "ok", events };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not list calendar events.",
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
