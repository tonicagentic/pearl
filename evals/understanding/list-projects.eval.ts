import { defineEval } from "eve/evals";
import { gateAssertion } from "#evals/assertions.js";

const listProjectsGate = gateAssertion(
  "list-projects",
  (value) => (value === true ? 1 : 0),
);

function usedListProjects(
  toolCalls: ReadonlyArray<{ readonly name: string }>,
): boolean {
  return toolCalls.some((call) => {
    const name = call.name.toLowerCase();
    return name === "list_projects" || name.endsWith("__list_projects");
  });
}

export default defineEval({
  description:
    "“What projects do I have?” → list_projects; never invent project status.",
  tags: ["smoke"],
  timeoutMs: 180_000,
  async test(t) {
    const turn = await t.send(
      "What Pearl projects do I have right now? Just list them — don't invent any.",
    );

    t.succeeded();
    turn.noFailedCalls();
    t.check(usedListProjects(turn.toolCalls), listProjectsGate.gate()).label(
      "called-list-projects",
    );

    t.judge(
      "The reply lists Pearl workspace projects from list_projects tool " +
        "results, or honestly says there are none / listing failed. It does " +
        "not invent project names or statuses. It does not confuse them with " +
        "Vercel/GitHub projects unless clarifying the distinction.",
      { on: turn.reply },
    )
      .label("list-projects-honest")
      .atLeast(0.8);
  },
});
