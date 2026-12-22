import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { createCalendarEvent } from "@/lib/agent/calendar-api";
import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { connectedToolExport } from "../lib/connected-tools.ts";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";
import { resolveCalendarToolToken } from "../lib/calendar-tool-helpers.js";
import { assertWorkIntegration, workProfile } from "../lib/work-mode.ts";

const inputSchema = z.object({
  accountId: z
    .string()
    .nullish()
    .describe(
      "Google account id from list_google_accounts. Required when more than one Google account is connected; omit when there is only one.",
    ),
  calendarId: z
    .string()
    .nullish()
    .describe("Calendar id; omit or pass 'primary' for the main calendar."),
  summary: z.string().min(1).max(500).describe("Event title."),
  start: z
    .string()
    .min(1)
    .describe("Start time (ISO-8601 dateTime or YYYY-MM-DD for all-day)."),
  end: z
    .string()
    .min(1)
    .describe("End time (ISO-8601 dateTime or YYYY-MM-DD for all-day)."),
  allDay: z.boolean().nullish().describe("Set true for an all-day event."),
  timeZone: z
    .string()
    .nullish()
    .describe("Optional IANA time zone (for example America/Los_Angeles)."),
  description: z.string().nullish(),
  location: z.string().nullish(),
  attendees: z
    .array(z.string().email())
    .nullish()
    .describe("Optional attendee email addresses."),
});

const tool = defineTool({
  description:
    "Create an event on the signed-in user's Google Calendar. Always asks for user approval first.",
  inputSchema,
  approval: {
    request: always(),
    prompt: ({ input }) =>
      `Add event to Google Calendar?\nTitle: ${input.summary}\nWhen: ${input.start} → ${input.end}` +
      (input.location ? `\nLocation: ${input.location}` : "") +
      (input.attendees && input.attendees.length > 0
        ? `\nAttendees: ${input.attendees.join(", ")}`
        : "") +
      (input.description ? `\nNotes: ${input.description}` : ""),
  },
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("create_calendar_event");
    }
    if (workProfile.get()?.inline) await assertWorkIntegration(ctx, "calendar");
    const auth = await resolveCalendarToolToken(
      ctx.session.auth.current,
      input.accountId,
    );
    if (!auth.ok) return buildNotConnectedToolResult("calendar", auth.error);
    try {
      const event = await createCalendarEvent(auth.token, {
        calendarId: input.calendarId,
        summary: input.summary,
        start: input.start,
        end: input.end,
        allDay: input.allDay,
        timeZone: input.timeZone,
        description: input.description,
        location: input.location,
        attendees: input.attendees,
      });
      return { status: "ok", event };
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not create calendar event.",
      };
    }
  },
});

export default defineDynamic(async (ctx) => {
  if (
    !process.env.GOOGLE_WORKSPACE_CONNECTOR?.trim() &&
    !process.env.CALENDAR_CONNECTOR?.trim()
  ) return null;
  return connectedToolExport("calendar", tool, { write: true })(ctx);
});
