import { defineTool } from "eve/tools";
import { z } from "zod";

import {
  getAppleSyncSourceState,
  listSyncedAppleReminders,
} from "@/lib/apple-sync/store";
import { requirePrincipalUser } from "#lib/principal.js";

const tool = defineTool({
  description:
    "List or search reminders synced from the user's iPhone Apple Reminders app (EventKit). " +
    "Defaults to incomplete reminders unless completed is passed.",
  inputSchema: z.object({
    completed: z.boolean().nullish(),
    listTitle: z.string().nullish(),
    query: z.string().nullish(),
    limit: z.number().int().min(1).max(150).nullish(),
  }),
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error", error: "Sign in to read Apple Reminders." };
    }
    const state = await getAppleSyncSourceState(auth.userId, "reminders");
    if (!state?.enabled) {
      return {
        status: "not_connected",
        error:
          "Apple Reminders is not enabled yet. Turn it on in Pearl iOS Settings → Apple Reminders.",
        reminders: [],
      };
    }
    const reminders = await listSyncedAppleReminders(auth.userId, {
      completed: input.completed ?? false,
      listTitle: input.listTitle,
      query: input.query,
      limit: input.limit,
    });
    return {
      status: "ok",
      lastSyncedAt: state.lastSyncedAt?.toISOString() ?? null,
      reminders,
    };
  },
});

export default tool;
