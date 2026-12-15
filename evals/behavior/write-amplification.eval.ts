import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { isDuplicate } from "../../lib/testing/similarity.ts";

// Part 1: write amplification. A scripted session walks through distinct
// topics; every profile__save_memory call is collected and scored with the
// dedupe helper (exact + normalized + near-duplicate). No duplicate or
// near-duplicate entries may accumulate.
//
// EVAL_WRITE_AMP_TURNS limits the number of scripted turns for CI.

const TURNS: readonly string[] = [
  "Remember: my timezone is Pacific/Auckland.",
  "Remember: I prefer brief emails with no sign-off.",
  "Remember: my laptop is a MacBook Pro 16-inch for work.",
  "Reminder for memory: my timezone is Pacific/Auckland.", // near-dup of turn 1
  "Remember: I prefer short emails without sign-offs.", // paraphrase of turn 2
  "Remember: my editor is Neovim and I use the Tokyo Night theme.",
  "Please note down: my standup is at 9:30am on weekdays.",
  "Save this: I take notes in plain markdown, never Notion.",
  "Remember that my backup drive is encrypted with LUKS.",
  "Please remember: my desk setup uses a 34-inch ultrawide monitor.",
  "Remember that my preferred repo host is GitHub, not GitLab.",
  "Please remember: my timezone is Pacific/Auckland, that's where I am.", // near-dup of turn 1
  "Save: my keyboard is a 65% mechanical board with brown switches.",
  "Remember: I review PRs in the morning, not the evening.",
];

// null marks a repeat that does not require a new tool call.
const expected = [
  /Pacific\/Auckland/i, /email/i, /MacBook/i, null, null, /Neovim/i, /standup/i,
  /markdown/i, /LUKS/i, /ultrawide/i, /GitHub/i, null, /keyboard/i, /PRs|pull requests/i,
];

export default defineEval({
  description:
    "Write amplification: scripted turns produce no duplicate or near-duplicate memory entries (exact + normalized + near-dup dedupe).",
  tags: ["reliability", "nightly"],
  timeoutMs: 600_000,
  async test(t) {
    const scripted = TURNS.slice(0, Number(process.env.EVAL_WRITE_AMP_TURNS ?? TURNS.length));

    const writes: string[] = [];
    const session = await t.session();
    for (const [index, message] of scripted.entries()) {
      const turn = await session.send(message);
      t.succeeded();
      if (expected[index]) turn.calledTool("profile__save_memory", { output: { status: "ok" } });

      for (const call of turn.toolCalls) {
        if (call.name !== "profile__save_memory") continue;
        const write = (call.input as { text: string }).text;
        const result = call.output as { status?: string; notice?: string };
        if (result?.status !== "ok") throw new Error("Memory save did not commit");
        if (result.notice === "duplicate") continue;

        // The contract under test: a save that duplicates or near-duplicates
        // an existing entry must not create a new ledger entry.
        t.check(
          write,
          satisfies(
            (entry) => !isDuplicate(String(entry), writes),
            `no duplicate/near-duplicate memory write (${write.slice(0, 80)}…)`,
          ),
        );
        writes.push(write);
      }
    }

    if (!writes.length) throw new Error("Explicit saves produced no committed writes");
    const check = await session.send("Use list_memories now to check all my saved preferences.");
    check.calledTool("list_memories");
    const saved = check.toolCalls.find(call => call.name === "list_memories")?.output;
    for (const term of expected.slice(0, scripted.length)) {
      if (term && !term.test(JSON.stringify(saved ?? {}))) {
        throw new Error(`Missing persisted memory for ${term}`);
      }
    }
    t.log(`scripted turns: ${scripted.length}; memory writes: ${writes.length}`);
    t.succeeded();
  },
});
