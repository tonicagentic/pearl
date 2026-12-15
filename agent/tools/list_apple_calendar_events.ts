import { defineTool } from "eve/tools";
import { z } from "zod";

import {
  getAppleSyncSourceState,
  listSyncedAppleCalendarEvents,
} from "@/lib/apple-sync/store";
import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { requirePrincipalUser } from "#lib/principal.js";

const tool = defineTool({
  deferred: true,
  description:
    "List or search events synced from the user's iPhone Apple Calendar (EventKit). " +
    "Pass ISO-8601 timeMin/timeMax to scope the date window.",
  inputSchema: z.object({
    timeMin: z.string().nullish(),
    timeMax: z.string().nullish(),
    calendarTitle: z.string().nullish(),
    query: z.string().nullish(),
    limit: z.number().int().min(1).max(100).nullish(),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error", error: "Sign in to read Apple Calendar." };
    }
    const state = await getAppleSyncSourceState(auth.userId, "calendar");
    if (!state?.enabled) {
      return {
        ...buildNotConnectedToolResult("apple_calendar"),
        events: [],
      };
    }
    const events = await listSyncedAppleCalendarEvents(auth.userId, {
      timeMin: input.timeMin,
      timeMax: input.timeMax,
      calendarTitle: input.calendarTitle,
      query: input.query,
      limit: input.limit,
    });
    return {
      status: "ok",
      lastSyncedAt: state.lastSyncedAt?.toISOString() ?? null,
      events,
    };
  },
});

export default tool;
