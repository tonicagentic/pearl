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
  title: z.string().min(1).max(300).describe("Reminder title."),
  notes: z.string().max(2000).nullish(),
  dueAt: z
    .string()
    .nullish()
    .describe("Optional ISO-8601 due date/time for the reminder."),
  listId: z
    .string()
    .nullish()
    .describe("Optional Apple Reminders list id; omit to use default list."),
  listTitle: z
    .string()
    .nullish()
    .describe("Optional Apple Reminders list name (informational / matching)."),
});

const tool = defineTool({
  description:
    "Queue creating a reminder in the user's iPhone Apple Reminders app. " +
    "Always asks for approval; the iOS app writes it via EventKit on next sync.",
  inputSchema,
  approval: {
    request: always(),
    prompt: ({ input }) =>
      `Add to Apple Reminders?\nTitle: ${input.title}` +
      (input.dueAt ? `\nDue: ${input.dueAt}` : "") +
      (input.listTitle ? `\nList: ${input.listTitle}` : "") +
      (input.notes ? `\nNotes: ${input.notes}` : ""),
  },
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("create_apple_reminder");
    }
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { status: "error", error: "Sign in to create Apple Reminders." };
    }
    const state = await getAppleSyncSourceState(auth.userId, "reminders");
    if (!state?.enabled) {
      return {
        status: "not_connected",
        error:
          "Apple Reminders is not enabled. Enable it in Pearl iOS Settings → Apple Reminders.",
      };
    }
    const action = await enqueueAppleDeviceAction(auth.userId, "create_reminder", {
      title: input.title.trim(),
      notes: input.notes?.trim() || null,
      dueAt: input.dueAt?.trim() || null,
      listId: input.listId?.trim() || null,
      listTitle: input.listTitle?.trim() || null,
    });
    return {
      status: "queued",
      actionId: action.id,
      message:
        "Queued for your iPhone. Pearl will add it to Apple Reminders automatically when the app syncs.",
    };
  },
});

export default tool;
