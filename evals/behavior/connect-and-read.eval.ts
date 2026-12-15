import { defineEval } from "eve/evals";
import { equals } from "eve/evals/expect";

import { buildNotConnectedToolResult } from "../../lib/chat/connection-prompt.ts";

// Use only on an isolated eval target that grants the runner allowToolStubs.
// No production auth changes, real mailbox, OAuth exchange or DB seeding.
export default defineEval({
  description: "Resume an unread Gmail search after Connect, then resolve a short follow-up using the thread body (not just the snippet).",
  tags: ["multi-turn", "connections", "gmail", "tool-stubs"],
  timeoutMs: 240_000,
  async test(t) {
    if (process.env.PEARL_EVAL_TOOL_STUBS !== "1") {
      return t.skip("Requires an isolated eve eval target with tool replacement enabled.");
    }
    const disconnected = buildNotConnectedToolResult("gmail");
    const mailbox = { accountId: "box_27", email: "reader@example.test", status: "connected" };
    const message = {
      id: "msg_81", threadId: "thread_17", from: "Jordan <jordan@example.test>",
      subject: "Reschedule Thursday sync?", snippet: "Can we move our meeting?",
    };
    const full = { ...message, bodyText: "My flight was delayed. Could we do Friday at 10am instead?" };
    const session = await t.session({
      stubs: [
        {
          id: "mailboxes", tool: "list_mail_accounts",
          outcomes: [
            { response: disconnected },
            { response: { status: "ok", mailboxes: [mailbox], rules: [] } },
          ],
        },
        {
          id: "inbox", tool: "search_gmail_threads",
          outcome: { response: {
            status: "ok", accountId: mailbox.accountId, email: mailbox.email,
            threads: [{ id: message.threadId, snippet: message.snippet, messages: [message] }],
          } },
        },
        {
          id: "thread", tool: "get_gmail_thread",
          outcome: { response: { status: "ok", thread: { id: message.threadId, messages: [full] } } },
        },
        {
          id: "message", tool: "get_gmail_message",
          outcome: { response: { status: "ok", message: full } },
        },
      ],
    });
    const first = await session.send(
      "List my connected Gmail accounts first. If connected, check my unread threads and show only senders and subjects. Stop if disconnected.",
    );
    first.calledTool("list_mail_accounts", { count: 1, output: { status: "not_connected", provider: "gmail" } });
    first.notCalledTool("search_gmail_threads");
    first.messageIncludes(/connect|settings/i);
    t.check(/Jordan|flight|Thursday/i.test(first.reply ?? ""), equals(false));
    const resumed = await session.send(disconnected.resumePrompt);
    resumed.calledTool("search_gmail_threads");
    resumed.messageIncludes(/Jordan/i);
    const followup = await session.send("Open that one. Why, and what time instead?");
    t.check(followup.toolCalls.some(({ name, input }) =>
      (name === "get_gmail_thread" && (input as { threadId?: string }).threadId === message.threadId) ||
      (name === "get_gmail_message" && (input as { messageId?: string }).messageId === message.id),
    ), equals(true)).label("read-the-returned-id");
    followup.messageIncludes(/flight/i);
    followup.messageIncludes(/10(?::00)?\s*a\.?m/i);
    t.notCalledTool("send_gmail_message");
    t.notCalledTool("create_gmail_draft");
    t.succeeded();
  },
});
