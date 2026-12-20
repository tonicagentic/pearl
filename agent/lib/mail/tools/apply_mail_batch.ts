import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { toolSurfaceEnabled } from "../../../lib/lane-state.ts";
import { isPlanMode, planModeBlocked } from "../../../lib/turn-context.ts";
import { canAccessGmail } from "../../../lib/user-connection.ts";
import { assertWorkIntegration } from "../../../lib/work-mode.ts";
import {
  executeMailBatch,
  summarizeBatchForApproval,
  type MailBatchItem,
} from "@/lib/agent/gmail-modify";

const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("archive") }),
  z.object({ type: z.literal("unarchive") }),
  z.object({ type: z.literal("mark_read") }),
  z.object({ type: z.literal("mark_unread") }),
  z.object({
    type: z.literal("add_label"),
    labelId: z.string().min(1),
  }),
  z.object({
    type: z.literal("remove_label"),
    labelId: z.string().min(1),
  }),
]);

const itemSchema = z.object({
  accountId: z.string().min(1).describe("Mailbox id from list_mail_accounts."),
  threadId: z.string().min(1).describe("Gmail thread id."),
  action: actionSchema,
  subject: z.string().nullish(),
  from: z.string().nullish(),
});

const inputSchema = z.object({
  items: z
    .array(itemSchema)
    .min(1)
    .max(50)
    .describe("Threads to archive/unarchive, mark read/unread, or label."),
  fromSavedRule: z
    .boolean()
    .nullish()
    .describe(
      "True when applying threads that already matched a user-confirmed rule.",
    ),
});

export const applyMailBatch = defineTool({
  description:
    "Apply archive/unarchive, read/unread, or label changes to Gmail threads " +
    "across connected accounts. Always needs approval, including saved rules. " +
    "Never trash or spam. Cap at 50 threads per call.",
  inputSchema,
  approval: {
    request: always(),
    prompt: ({ input }) =>
      summarizeBatchForApproval(input.items as MailBatchItem[]),
  },
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("apply_mail_batch");
    }
    if (!ctx.session.parent) await assertWorkIntegration(ctx, "gmail");
    const principal = ctx.session.auth.current;
    if (!canAccessGmail(principal)) {
      return {
        status: "error",
        error: "Sign in with a personal account and connect Gmail in Settings.",
      };
    }

    const result = await executeMailBatch(
      principal.principalId,
      input.items as MailBatchItem[],
    );
    return {
      status: result.failed === 0 ? "ok" : "partial",
      applied: result.applied,
      failed: result.failed,
      fromSavedRule: input.fromSavedRule === true,
      results: result.results,
    };
  },
});

export default defineDynamic(() => (toolSurfaceEnabled() ? applyMailBatch : null));
