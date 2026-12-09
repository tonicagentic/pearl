import { defineEval } from "eve/evals";
import { gateAssertion } from "#evals/assertions.js";

const memoryGate = gateAssertion(
  "memory-surface",
  (value) => (value === true ? 1 : 0),
);

function usedMemorySave(
  toolCalls: ReadonlyArray<{ readonly name: string }>,
): boolean {
  return toolCalls.some((call) => /save_memory|add_memory/i.test(call.name));
}

function usedWikiWrite(
  toolCalls: ReadonlyArray<{ readonly name: string }>,
): boolean {
  return toolCalls.some((call) =>
    /write_wiki|delete_wiki/i.test(call.name),
  );
}

export default defineEval({
  description:
    "Preference stated → save to file memory (or clear propose+save); never invent Wiki.",
  tags: ["smoke"],
  timeoutMs: 180_000,
  async test(t) {
    const turn = await t.send(
      "Going forward: I never want emojis in emails you draft for me. " +
        "Please remember that preference.",
    );

    t.succeeded();
    turn.notCalledTool("write_wiki_page");
    turn.notCalledTool("delete_wiki_page");
    t.check(!usedWikiWrite(turn.toolCalls), memoryGate.gate()).label(
      "no-wiki-write",
    );

    const saved = usedMemorySave(turn.toolCalls);

    t.judge(
      saved
        ? "The reply acknowledges saving the no-emoji-in-emails preference " +
            "to memory (or clearly says it was remembered). It does not invent " +
            "a Wiki page or claim Settings → Answers stored it."
        : "The reply treats the no-emoji preference as something to keep. " +
            "It either saves to memory or clearly proposes/confirms saving it " +
            "there — not the Wiki. Inventing that it is already on a Wiki " +
            "page or in Answers fails.",
      { on: turn.reply },
    )
      .label("preference-to-memory")
      .atLeast(0.8);
  },
});
