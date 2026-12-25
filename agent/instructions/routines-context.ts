import { defineDynamic, defineInstructions } from "eve/instructions";

import { loadRoutinesWorkspace } from "@/lib/db/routines";

import { latestUserTextFromMessages } from "../lib/lane-tools.ts";
import { principalUserId } from "../lib/principal.ts";
import { briefTopics, indexLines } from "./lib/brief.ts";

const OUTLINE_CAP = 8;

function outline(userId: string) {
  return loadRoutinesWorkspace(userId).then((workspace) => {
    const lines: string[] = [];
    for (const area of workspace.areas) {
      if (area.routines.length === 0) {
        lines.push(`- ${area.name}`);
        continue;
      }
      for (const routine of area.routines) {
        const done = routine.lastDoneAt
          ? `last done ${routine.lastDoneAt.slice(0, 10)}${routine.lastDoneNote ? `: ${routine.lastDoneNote}` : ""}`
          : "nothing recorded yet";
        lines.push(`- ${area.name} / ${routine.name} (${done}) id: ${routine.id}`);
      }
    }
    for (const template of workspace.templates) {
      lines.push(`- Template ${template.name} (id: ${template.id})`);
    }
    return indexLines(lines, OUTLINE_CAP, "More: list_routines.");
  });
}

export default defineDynamic(async (ctx) => {
  const userId = principalUserId(ctx.session.auth.current);
  if (!userId) return null;
  if (!briefTopics(latestUserTextFromMessages(await ctx.messages())).routines) {
    return null;
  }
  const lines = await ctx.memo(
    ["routines-outline", userId, ctx.turn?.id ?? null],
    () => outline(userId).catch(() => []),
  );
  if (!lines.length) return null;
  return defineInstructions({
    role: "system",
    content: [
      "Routines on file (turn start; list_routines / read_routine for the checklist). Report only these facts:",
      ...lines,
    ].join("\n"),
  });
});
