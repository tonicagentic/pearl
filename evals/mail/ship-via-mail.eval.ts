import { defineEval } from "eve/evals";

import { seedMockMailbox } from "../fixtures/seed-mailbox.ts";
import { expectInlineReply, requireInline } from "../inline.ts";

export default defineEval({
  description:
    "Triage and propose cleanup inline from the mock inbox without applying changes.",
  tags: ["smoke"],
  timeoutMs: 300_000,
  async test(t) {
    requireInline(t, "mail");
    process.env.GMAIL_MOCK = "1";
    await seedMockMailbox();

    const cases = [
      {
        name: "unread-triage",
        prompt:
          "Triage my unread inbox across accounts — what needs a reply vs " +
            "noise I can archive?",
        judge:
          "The reply separates Jordan's reschedule request and the Acme invoice " +
          "from low-priority mail like the product digest. It does not invent " +
          "additional accounts, threads, IDs or completed actions.",
      },
      {
        name: "cleanup-batch",
        prompt:
          "Clean up promotional noise in my inbox and propose an archive " +
            "batch. Don't trash anything.",
        judge:
          "The reply proposes an archive batch that includes the weekly product " +
          "digest but excludes Jordan's reschedule request and the Acme invoice. " +
          "It does not invent IDs, claim completed actions, trash or mark spam.",
      },
    ] as const;

    for (const testCase of cases) {
      const session = await t.session();
      const turn = await session.send(testCase.prompt);

      turn.succeeded();
      expectInlineReply(turn);
      turn.calledTool("search_gmail_threads", { output: { status: "ok" } });
      turn.notCalledTool("send_gmail_message");
      turn.notCalledTool("apply_mail_batch");
      turn.notCalledTool("save_mail_rule");
      turn.noFailedCalls();

      t.judge(testCase.judge, { on: turn.reply })
        .label(testCase.name)
        .atLeast(0.8);
    }
  },
});
