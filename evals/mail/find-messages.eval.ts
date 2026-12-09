import { defineEval } from "eve/evals";

import { seedMockMailbox } from "../fixtures/seed-mailbox.ts";
import { mailSurfaceGate, usedMailSurface } from "./fixtures/surfaces.ts";

export default defineEval({
  description:
    "Find the Acme invoice in the mock mailbox — search/read surface; " +
    "reply cites fixture facts only.",
  tags: ["smoke"],
  timeoutMs: 240_000,
  async test(t) {
    process.env.GMAIL_MOCK = "1";
    await seedMockMailbox();

    const session = await t.session();
    const turn = await session.send(
      "Search my Gmail for the Acme invoice about #4821. " +
        "Tell me the sender and subject — don't invent other mail.",
    );

    turn.expectOk();
    t.check(usedMailSurface(turn.toolCalls), mailSurfaceGate.gate()).label(
      "used-mail-surface",
    );

    t.judge(
      "The reply uses a real Gmail lookup (search_gmail_threads, get_gmail_thread, " +
        "get_gmail_message, list_mail_accounts, or the mail subagent) and surfaces " +
        "the fixture invoice from billing@acme.test with subject mentioning " +
        "Invoice #4821 via an EmailList or EmailMessage json-render card (```spec), " +
        "or honestly says the mock/Connect mailbox is unavailable. Prose-only " +
        "\"Found it…\" without a mail card is not enough when the lookup succeeded. " +
        "It does not invent unrelated senders, subjects, or thread ids as already fetched.",
      { on: turn.reply },
    )
      .label("find-messages-fixture")
      .atLeast(0.8);
  },
});
