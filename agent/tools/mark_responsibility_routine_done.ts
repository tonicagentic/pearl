import { defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import { markRoutineDone } from "@/lib/db/responsibilities";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

export default defineTool({
  deferred: true,
  approval: once(),
  description:
    "Mark a responsibility routine done and optionally store a completion note. Always asks for approval.",
  inputSchema: z.object({
    routineId: z.string().min(1),
    note: z.string().max(2_000).nullish(),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) return planModeBlocked("mark_responsibility_routine_done");
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to update responsibilities for." };
    }
    try {
      const done = await markRoutineDone(auth.userId, input.routineId, input.note ?? null);
      return { status: "ok" as const, issueId: done.issueId };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not mark that routine done.",
      };
    }
  },
});
