import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import {
  enqueueAppleDeviceAction,
  getAppleSyncSourceState,
} from "@/lib/apple-sync/store";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

const inputSchema = z.object({
  title: z.string().min(1).max(300).describe("Event title."),
  startAt: z.string().min(1).describe("ISO-8601 start date/time."),
  endAt: z.string().min(1).describe("ISO-8601 end date/time."),
  allDay: z.boolean().nullish(),
  location: z.string().max(500).nullish(),
  notes: z.string().max(2000).nullish(),
  calendarId: z
    .string()
    .nullish()
    .describe("Optional Apple Calendar id; omit to use the default calendar."),
});

const tool = defineTool({
  description:
    "Queue creating a calendar event in the user's iPhone Apple Calendar (EventKit). " +
    "Always asks for approval; the iOS app writes it on next sync.",
  inputSchema,
  approval: {
    request: always(),
    prompt: ({ input }) =>
      `Add event to Apple Calendar?\nTitle: ${input.title}\nWhen: ${input.startAt} → ${input.endAt}` +
      (input.location ? `\nLocation: ${input.location}` : "") +
      (input.notes ? `\nNotes: ${input.notes}` : ""),
  },
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("create_apple_calendar_event");
    }
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error", error: "Sign in to create Apple Calendar events." };
    }
    const state = await getAppleSyncSourceState(auth.userId, "calendar");
    if (!state?.enabled) {
      return {
        status: "not_connected",
        error:
          "Apple Calendar is not enabled. Enable it in Pearl iOS Settings → Calendar.",
      };
    }
    const action = await enqueueAppleDeviceAction(
      auth.userId,
      "create_calendar_event",
      {
        title: input.title.trim(),
        startAt: input.startAt.trim(),
        endAt: input.endAt.trim(),
        allDay: Boolean(input.allDay),
        location: input.location?.trim() || null,
        notes: input.notes?.trim() || null,
        calendarId: input.calendarId?.trim() || null,
      },
    );
    return {
      status: "queued",
      actionId: action.id,
      message:
        "Queued for your iPhone. Pearl will add it to Apple Calendar automatically when the app syncs.",
    };
  },
});

export default tool;
