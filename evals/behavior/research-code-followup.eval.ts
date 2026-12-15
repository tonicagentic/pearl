import { defineEval } from "eve/evals";
import { equals } from "eve/evals/expect";

import { EPHEMERAL_MARKER, WORK_MODE_MARKER } from "../../lib/agent-mode-context.ts";
import { expectInlineReply, expectNoCodeExecution, expectResearch, requireInline } from "../inline.ts";

// The eval driver has no persisted chat row. Temporary chats carry the
// selection per turn and can work on a snippet without a linked checkout.
function mode(value: "researcher" | "coder" | "auto") {
  return { clientContext: { [EPHEMERAL_MARKER]: "true", [WORK_MODE_MARKER]: value } };
}

export default defineEval({
  description: "Research → Code → Auto: keep the same session, research finding and user constraints.",
  tags: ["reliability", "multi-turn", "nightly", "costs-exa"],
  timeoutMs: 360_000,
  async test(t) {
    requireInline(t, "researcher", "coder");
    const session = await t.session();
    const research = await session.send(
      "Check MDN and cite the Promise API that waits for all inputs even when some reject, " +
        "preserving input order. My helper will be called collectOrchid. No code yet.",
      mode("researcher"),
    );
    expectResearch(t, research);
    research.messageIncludes(/developer\.mozilla\.org/i);
    research.messageIncludes(/allSettled/);

    const code = await session.send(
      "Now implement that helper in TypeScript using the API you found. Accept Promise<string>[] " +
        "and substitute 'offline' for each rejection. Show just the snippet, no file changes.",
      mode("coder"),
    );
    expectInlineReply(code);
    code.messageIncludes(/collectOrchid/);
    code.messageIncludes(/Promise\.allSettled/);
    code.messageIncludes(/offline/);

    const followup = await session.send(
      "Change it to use null instead. Keep the same name and order. Show the revised snippet here.",
      mode("auto"),
    );
    expectInlineReply(followup);
    followup.messageIncludes(/collectOrchid/);
    followup.messageIncludes(/Promise\.allSettled/);
    followup.messageIncludes(/\bnull\b/);

    for (const turn of [research, code, followup]) {
      t.check(turn.sessionId, equals(session.id));
      expectNoCodeExecution(turn);
      turn.notCalledTool("write_file");
      turn.notCalledTool("edit_file");
    }
    t.succeeded();
    t.judge(
      "The MDN finding is applied in both TypeScript snippets. collectOrchid preserves input " +
        "order and fulfilled strings, including empty strings. The first implementation maps " +
        "rejections to 'offline'; the revision uses null instead, with compatible types. " +
        "No re-asking for the task or claims of edits or test runs.",
      { on: session.transcript },
    ).atLeast(0.8);
  },
});
