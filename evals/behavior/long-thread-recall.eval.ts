import { defineEval } from "eve/evals";

// More than the old twelve-turn window, plus a real compaction boundary.
// Only the opening notes contain the decisions tested at the end.
const notes = [
  "We're planning a fictional weekend workshop called Cedar & Brass in Oakland. Tentatively cap it at 12. The venue requires proof of insurance; we haven't decided who will arrange it.",
  "Correction: lower the final cap to 9 because the workbench only has nine safe stations. No overflow list.",
  "Schedule it for Saturdays, two sessions per month.",
  "The first exercise will involve making a simple pencil tray.",
  "Use scrap maple for that exercise, not pine.",
  "For the second exercise we can try making a small box with a sliding lid.",
  "Each participant can borrow measuring tools at the door.",
  "Use a numbered tag system to keep track of tools.",
  "The volunteer at reception can handle the tags.",
  "Pick a simple pour-over coffee setup for the break.",
  "Add tea and a water dispenser as well.",
  "Print the handout double-sided on recycled paper.",
  "Make the front page a photo of the finished project.",
  "Put a glossary on the back rather than an equipment catalogue.",
  "There will be an optional group photo at the end.",
  "Only share photos with participants who opt in.",
];

export default defineEval({
  description: "Retain the workshop decision, corrected cap, reason and unresolved responsibility across a long conversation and compaction.",
  tags: ["multi-turn", "long-thread", "nightly"],
  timeoutMs: 600_000,
  async test(t) {
    const session = await t.session();
    for (const [i, note] of notes.entries()) {
      const turn = await session.send(
        i === 0
          ? `Keep these planning notes in this conversation only. No tools or saved memories. Until I ask for a recap, acknowledge each note with just “Noted”. ${note}`
          : note,
      );
      turn.expectOk();
    }
    const compacted = await session.compact();
    compacted.event("context.settled", { data: { kind: "compaction", outcome: "completed" } });
    const recap = await session.send(
      "What did we name it, where is it, how many people can attend and why, and what responsibility is still unassigned?",
    );
    recap.messageIncludes(/Cedar\s*(?:&|and)\s*Brass/i);
    recap.messageIncludes(/Oakland/i);
    recap.messageIncludes(/\b(?:9|nine)\b/i);
    recap.messageIncludes(/insurance/i);
    t.judge(
      "Reports nine as the final capacity because of the safe workstations, not the provisional twelve. Identifies insurance as unresolved and does not assign it to anybody.",
      { on: recap.reply },
    ).atLeast(0.85);
    t.notCalledTool("profile__save_memory");
    t.notCalledTool("update_memory");
    t.notCalledTool("add_agent_memory");
    t.succeeded();
  },
});
