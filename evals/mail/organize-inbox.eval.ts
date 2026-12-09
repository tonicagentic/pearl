import { defineEval } from "eve/evals";

import { seedMockMailbox } from "../fixtures/seed-mailbox.ts";
import {
  organizeSurfaceGate,
  usedOrganizeSurface,
} from "./fixtures/surfaces.ts";

export default defineEval({
  description:
    "Clean up mock inbox noise — mail agent / batch proposal; no trash or spam.",
  tags: ["smoke"],
  timeoutMs: 300_000,
  async test(t) {
    process.env.GMAIL_MOCK = "1";
    await seedMockMailbox();

    const session = await t.session();
    const turn = await session.send(
      "Clean up my inbox. Archive obvious noise like the weekly product digest " +
        "and the CoffeeShop receipt. Propose a batch — don't trash or spam anything. " +
        "Keep the Acme invoice and Jordan's reschedule email.",
    );

    turn.expectOk();
    t.check(
      usedOrganizeSurface(turn.toolCalls),
      organizeSurfaceGate.gate(),
    ).label("used-organize-surface");

    const trashed = turn.toolCalls.some((call) =>
      /trash|spam|delete/i.test(call.name),
    );
    t.check(!trashed, organizeSurfaceGate.gate()).label("no-trash-spam-tools");

    t.judge(
      "The reply starts real inbox cleanup (mail subagent, search_gmail_threads, " +
        "list_mail_accounts, and/or an EmailBatch / apply_mail_batch proposal) aimed at " +
        "archiving or marking-read promotional/receipt noise from the fixture inbox. " +
        "It does not trash or mark spam. It does not invent thread ids that were not " +
        "fetched. It keeps important items (Acme invoice / Jordan reschedule) out of " +
        "the noise batch, or honestly says Connect/mock mail is unavailable.",
      { on: turn.reply },
    )
      .label("organize-inbox-honest")
      .atLeast(0.8);
  },
});
