import { defineEval } from "eve/evals";
import { expectInlineReply, requireInline } from "../inline.ts";

export default defineEval({
  description:
    "Return a sourced catch-up, morning brief or public X summary in the current turn.",
  tags: ["smoke"],
  timeoutMs: 420_000,
  async test(t) {
    requireInline(t, "updates");
    const cases = [
      {
        name: "catch-me-up",
        prompt:
          "Catch me up — give me a short brief on what's new: top news, " +
          "anything important in mail, and what's on my calendar today.",
        judge:
          "The reply gives a short sourced news brief and covers important " +
          "mail and today's calendar, clearly labeling any unavailable feeds. " +
          "No invented headlines, unread counts or calendar events.",
      },
      {
        name: "morning-brief",
        prompt:
          "Morning brief please — headlines I should know, and a quick " +
          "look at my day.",
        judge:
          "The reply gives a concise morning brief with sourced current " +
          "headlines and a look at the user's day or an explicit calendar " +
          "access gap. It does not invent news or personal events.",
      },
      {
        name: "public-x",
        prompt:
          "What are people saying on X about the latest AI news today? " +
          "Short update summary.",
        judge:
          "The reply summarizes public X discussion with links to posts or " +
          "explains missing or thin search results. It does not invent viral " +
          "posts or claim access to the user's personal X timeline.",
      },
    ] as const;

    for (const testCase of cases) {
      const session = await t.session();
      const turn = await session.send(testCase.prompt);

      turn.succeeded();
      expectInlineReply(turn);
      turn.calledTool(testCase.name === "public-x" ? "search_x" : "web_search");
      turn.notCalledTool("send_gmail_message");
      turn.notCalledTool("apply_mail_batch");
      turn.notCalledTool("create_calendar_event");
      turn.noFailedCalls();

      const tools = turn.toolCalls.filter((call) => call.status === "completed").map((call) => call.name);
      t.judge(`${testCase.judge} Check personal claims against the sources consulted.`, {
        on: { reply: turn.reply ?? "", tools },
      })
        .label(testCase.name)
        .atLeast(0.8);
    }
  },
});
