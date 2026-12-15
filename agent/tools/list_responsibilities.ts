import { defineTool } from "eve/tools";
import { z } from "zod";

import { loadResponsibilityWorkspace } from "@/lib/db/responsibilities";

import { requirePrincipalUser } from "#lib/principal.js";

/** Areas, routines, and templates. Checklist steps stay on read_responsibility. */
export default defineTool({
  deferred: true,
  description:
    "List the user's Responsibilities: tracked areas, each routine's cadence, " +
    "next due date, last-done date and note, and open task id if one is already " +
    "spawned. Templates are names and ids. Checklist steps stay out — use " +
    "read_responsibility. Report only stored facts. Do not turn this into a score.",
  async execute(_input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to list responsibilities for." };
    }

    try {
      const workspace = await loadResponsibilityWorkspace(auth.userId);
      return {
        areas: workspace.areas.map((area) => ({
          id: area.id,
          name: area.name,
          routines: area.routines.map((routine) => ({
            id: routine.id,
            name: routine.name,
            cadence: routine.cadence,
            scheduleLabel: routine.scheduleLabel,
            nextDue: routine.nextDue,
            lastDoneAt: routine.lastDoneAt,
            lastDoneNote: routine.lastDoneNote,
            openIssueId: routine.openIssueId,
          })),
        })),
        templates: workspace.templates.map((template) => ({
          id: template.id,
          name: template.name,
        })),
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : "Could not list responsibilities.",
      };
    }
  },
  inputSchema: z.object({}),
  outputSchema: z.object({
    error: z.string().optional(),
    areas: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          routines: z.array(
            z.object({
              id: z.string(),
              name: z.string(),
              cadence: z.string().nullable(),
              scheduleLabel: z.string(),
              nextDue: z.string().nullable(),
              lastDoneAt: z.string().nullable(),
              lastDoneNote: z.string().nullable(),
              openIssueId: z.string().nullable(),
            }),
          ),
        }),
      )
      .optional(),
    templates: z
      .array(z.object({ id: z.string(), name: z.string() }))
      .optional(),
  }),
});
