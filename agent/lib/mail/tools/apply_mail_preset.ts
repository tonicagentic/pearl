import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { searchGmailThreads } from "@/lib/agent/gmail-api";
import {
  executeMailBatch,
  summarizeBatchForApproval,
  type MailBatchAction,
  type MailBatchItem,
} from "@/lib/agent/gmail-modify";
import { getGmailTokenForMailbox } from "@/lib/mail/accounts";
import { toolSurfaceEnabled } from "../../../lib/lane-state.ts";
import { isPlanMode, planModeBlocked } from "../../../lib/turn-context.ts";
import { canAccessGmail } from "../../../lib/user-connection.ts";
import { assertWorkIntegration } from "../../../lib/work-mode.ts";

const presetSchema = z.enum([
  "archive_read_promotions",
  "archive_read_forums",
  "archive_read_social",
  "mark_updates_read",
]);

const inputSchema = z.object({
  accountId: z
    .string()
    .nullish()
    .describe(
      "Mailbox id from list_mail_accounts. Required when more than one mailbox is connected.",
    ),
  preset: presetSchema,
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .nullish()
    .describe("Max threads to clean up in this run (default 25)."),
});

const PRESETS: Record<
  z.infer<typeof presetSchema>,
  {
    readonly title: string;
    readonly query: string;
    readonly action: MailBatchAction;
  }
> = {
  archive_read_promotions: {
    title: "Archive read promotions",
    query: "in:inbox category:promotions -is:unread",
    action: { type: "archive" },
  },
  archive_read_forums: {
    title: "Archive read forums",
    query: "in:inbox category:forums -is:unread",
    action: { type: "archive" },
  },
  archive_read_social: {
    title: "Archive read social",
    query: "in:inbox category:social -is:unread",
    action: { type: "archive" },
  },
  mark_updates_read: {
    title: "Mark updates as read",
    query: "in:inbox category:updates is:unread",
    action: { type: "mark_read" },
  },
};

export const applyMailPreset = defineTool({
  description:
    "One-click Gmail cleanup presets. Finds matching inbox threads and applies " +
    "archive or read-state changes in one approval-gated action.",
  inputSchema,
  approval: {
    request: always(),
    prompt: ({ input }) => {
      const preset = PRESETS[input.preset];
      const limit = input.limit ?? 25;
      const previewItems: MailBatchItem[] = Array.from(
        { length: Math.min(limit, 8) },
        (_, index) => ({
          accountId: input.accountId ?? "selected mailbox",
          threadId: `match-${index + 1}`,
          action: preset.action,
          subject: preset.title,
          from: `query: ${preset.query}`,
        }),
      );
      return (
        `${preset.title} (up to ${limit} thread(s))?\n` +
        summarizeBatchForApproval(previewItems)
      );
    },
  },
  async execute(input, ctx) {
    if (isPlanMode()) return planModeBlocked("apply_mail_preset");
    if (!ctx.session.parent) await assertWorkIntegration(ctx, "gmail");

    const principal = ctx.session.auth.current;
    if (!canAccessGmail(principal)) {
      return {
        status: "error",
        error: "Sign in with a personal account and connect Gmail in Settings.",
      };
    }

    const preset = PRESETS[input.preset];
    const limit = input.limit ?? 25;

    let mailboxId: string;
    let token: string;
    let email: string | null;
    try {
      const resolved = await getGmailTokenForMailbox(
        principal.principalId,
        input.accountId ?? undefined,
      );
      mailboxId = resolved.mailbox.id;
      token = resolved.token;
      email = resolved.mailbox.emailLabel;
    } catch (cause) {
      return {
        status: "error",
        error:
          cause instanceof Error
            ? cause.message
            : "Could not resolve the Gmail mailbox.",
      };
    }

    const matches = await searchGmailThreads(token, {
      query: preset.query,
      pageSize: Math.min(limit, 50),
    });
    const items: MailBatchItem[] = matches.threads.slice(0, limit).map((thread) => ({
      accountId: mailboxId,
      threadId: thread.id,
      action: preset.action,
      subject: thread.messages?.[0]?.subject ?? null,
      from: thread.messages?.[0]?.from ?? null,
    }));

    if (items.length === 0) {
      return {
        status: "ok",
        preset: input.preset,
        title: preset.title,
        query: preset.query,
        email,
        accountId: mailboxId,
        matched: 0,
        applied: 0,
        failed: 0,
        results: [] as const,
      };
    }

    const result = await executeMailBatch(principal.principalId, items);
    return {
      status: result.failed === 0 ? "ok" : "partial",
      preset: input.preset,
      title: preset.title,
      query: preset.query,
      email,
      accountId: mailboxId,
      matched: items.length,
      applied: result.applied,
      failed: result.failed,
      results: result.results,
    };
  },
});

export default defineDynamic(() => (toolSurfaceEnabled() ? applyMailPreset : null));
