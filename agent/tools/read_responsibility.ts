import { defineTool } from "eve/tools";
import { z } from "zod";

import { readResponsibility } from "@/lib/db/responsibilities";

import { requirePrincipalUser } from "#lib/principal.js";

/** One routine or template, including its checklist and recent notes. */
export default defineTool({
  deferred: true,
  description:
    "Read one Responsibilities routine or checklist template by id (from " +
    "list_responsibilities). Returns the schedule, checklist steps, and recent " +
    "completion notes. Report only what is stored. Do not invent a last-done date.",
  async execute(input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to read a responsibility for." };
    }

    try {
      const row = await readResponsibility(auth.userId, input.id.trim());
      if (!row) {
        return { error: "Responsibility not found. List them first." };
      }
      return { responsibility: row };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : "Could not read that responsibility.",
      };
    }
  },
  inputSchema: z.object({
    id: z.string().min(1),
  }),
  outputSchema: z.object({
    error: z.string().optional(),
    responsibility: z.unknown().optional(),
  }),
});
