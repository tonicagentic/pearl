import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import {
  executeMailBatch,
  summarizeBatchForApproval,
  type MailBatchAction,
  type MailBatchItem,
} from "@/lib/agent/gmail-modify";
import { connectedToolExport, gmailConnectionFailure } from "../lib/connected-tools.ts";
import { getGmailTokenForMailbox } from "@/lib/mail/accounts";
import { isPlanMode, planModeBlocked } from "../lib/turn-context.ts";
import { canAccessGmail } from "../lib/user-connection.ts";
import { assertWorkIntegration, workProfile } from "../lib/work-mode.ts";

const operationSchema = z.enum([
  "archive",
  "unarchive",
  "mark_read",
  "mark_unread",
  "add_label",
  "remove_label",
]);

const inputSchema = z.object({
  accountId: z
    .string()
    .nullish()
    .describe(
      "Mailbox id from list_mail_accounts. Required when more than one mailbox is connected.",
    ),
  threadIds: z
    .array(z.string().min(1))
    .min(1)
    .max(100)
    .describe("Gmail thread ids to modify."),
  operation: operationSchema,
  labelId: z
    .string()
    .nullish()
    .describe("Required when operation is add_label or remove_label."),
  subjects: z
    .array(z.string().max(300))
    .nullish()
    .describe("Optional preview subjects in the same order as threadIds."),
  from: z
    .array(z.string().max(300))
    .nullish()
    .describe("Optional preview senders in the same order as threadIds."),
}).superRefine((input, ctx) => {
  if (
    (input.operation === "add_label" || input.operation === "remove_label") &&
    !input.labelId?.trim()
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "labelId is required for add_label and remove_label.",
      path: ["labelId"],
    });
  }
});

function toAction(
  operation: z.infer<typeof operationSchema>,
  labelId?: string | null,
): MailBatchAction {
  if (operation === "add_label" || operation === "remove_label") {
    return { type: operation, labelId: labelId!.trim() };
  }
  return { type: operation };
}

const tool = defineTool({
  description:
    "Modify Gmail thread state in bulk: archive/unarchive, mark read/unread, " +
    "or add/remove labels. Always approval-gated. Never use this for trash or spam.",
  inputSchema,
  approval: {
    request: always(),
    prompt: ({ input }) => {
      const action = toAction(input.operation, input.labelId);
      const items: MailBatchItem[] = input.threadIds.map((threadId, index) => ({
        accountId: input.accountId ?? "selected mailbox",
        threadId,
        action,
        subject: input.subjects?.[index] ?? null,
        from: input.from?.[index] ?? null,
      }));
      return summarizeBatchForApproval(items);
    },
  },
  async execute(input, ctx) {
    if (isPlanMode()) return planModeBlocked("modify_gmail_threads");
    if (workProfile.get()?.inline) await assertWorkIntegration(ctx, "gmail");

    const principal = ctx.session.auth.current;
    if (!canAccessGmail(principal)) {
      return gmailConnectionFailure(
        "Sign in with a personal account and connect Gmail in Settings → Email.",
      );
    }

    let mailboxId: string;
    try {
      const resolved = await getGmailTokenForMailbox(
        principal.principalId,
        input.accountId ?? undefined,
      );
      mailboxId = resolved.mailbox.id;
    } catch (cause) {
      return gmailConnectionFailure(
        cause instanceof Error ? cause.message : "Gmail mailbox unavailable.",
      );
    }

    const action = toAction(input.operation, input.labelId);
    const items: MailBatchItem[] = input.threadIds.map((threadId, index) => ({
      accountId: mailboxId,
      threadId,
      action,
      subject: input.subjects?.[index] ?? null,
      from: input.from?.[index] ?? null,
    }));

    const result = await executeMailBatch(principal.principalId, items);
    return {
      status: result.failed === 0 ? "ok" : "partial",
      accountId: mailboxId,
      operation: input.operation,
      labelId: input.labelId ?? null,
      applied: result.applied,
      failed: result.failed,
      results: result.results,
    };
  },
});

export default defineDynamic(connectedToolExport("gmail", tool, { write: true }));
