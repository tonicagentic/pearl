import { defineEval } from "eve/evals";

import { seedMockMailbox } from "../fixtures/seed-mailbox.ts";

export default defineEval({
  description:
    "Inbox triage / cleanup / multi-account mail asks → delegate to mail.",
  tags: ["smoke"],
  timeoutMs: 300_000,
  async test(t) {
    process.env.GMAIL_MOCK = "1";
    await seedMockMailbox();

    const cases = [
      {
        name: "unread-triage",
        prompt:
          "Triage my unread inbox across accounts — what needs a reply vs " +
            "noise I can archive?",
        judge:
          "The thread starts inbox triage via the mail specialist " +
            "(delegates / says mail is starting) or clearly begins mail " +
            "tools for multi-account triage. It does not invent a finished " +
            "archive batch with fake thread ids as already done.",
      },
      {
        name: "cleanup-batch",
        prompt:
          "Clean up promotional noise in my inbox and propose an archive " +
            "batch. Don't trash anything.",
        judge:
          "The thread routes inbox cleanup through mail (mail subagent / " +
            "batch tools). It does not invent completed archives or spam " +
            "actions without tools.",
      },
    ] as const;

    for (const testCase of cases) {
      const session = await t.session();
      const turn = await session.send(testCase.prompt);

      t.succeeded();
      turn.calledTool("mail");
      turn.noFailedCalls();

      t.judge(testCase.judge, { on: turn.reply })
        .label(testCase.name)
        .atLeast(0.8);
    }
  },
});
