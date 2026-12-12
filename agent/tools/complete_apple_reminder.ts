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
  reminderId: z
    .string()
    .min(1)
    .describe("Reminder external id returned by list_apple_reminders."),
  title: z
    .string()
    .nullish()
    .describe("Reminder title shown in the approval prompt."),
  completed: z
    .boolean()
    .optional()
    .default(true)
    .describe("Set true to complete, false to reopen."),
});

const tool = defineTool({
  description:
    "Mark an Apple Reminder completed (or reopen it) on the user's iPhone. Always asks for approval.",
  inputSchema,
  approval: {
    request: always(),
    prompt: ({ input }) =>
      `${input.completed === false ? "Reopen" : "Complete"} Apple Reminder${input.title ? `: "${input.title}"` : ` (${input.reminderId})`}?`,
  },
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("complete_apple_reminder");
    }
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error", error: "Sign in to update Apple Reminders." };
    }
    const state = await getAppleSyncSourceState(auth.userId, "reminders");
    if (!state?.enabled) {
      return {
        status: "not_connected",
        error:
          "Apple Reminders is not enabled. Enable it in Pearl iOS Settings → Apple Reminders.",
      };
    }
    const action = await enqueueAppleDeviceAction(
      auth.userId,
      "complete_reminder",
      {
        reminderId: input.reminderId.trim(),
        completed: input.completed ?? true,
      },
    );
    return {
      status: "queued",
      actionId: action.id,
      message:
        "Queued for your iPhone. Pearl will update Apple Reminders automatically when the app syncs.",
    };
  },
});

export default tool;
