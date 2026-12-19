import { defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import { saveRoutine } from "@/lib/db/responsibilities";
import { formatRoutineSchedule } from "@/lib/lists/schedule";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

const cadenceSchema = z.enum(["daily", "weekly", "monthly", "yearly"]);

export default defineTool({
  deferred: true,
  approval: once(),
  description:
    "Create or update a tracked responsibility routine, including cadence and checklist items. Always asks for approval.",
  inputSchema: z.object({
    routineId: z.string().nullish(),
    areaId: z.string(),
    name: z.string().trim().min(1).max(140),
    cadence: cadenceSchema,
    weekday: z.number().int().min(0).max(6).nullish(),
    monthDay: z.number().int().min(1).max(31).nullish(),
    month: z.number().int().min(1).max(12).nullish(),
    leadDays: z.number().int().min(0).max(60).nullish(),
    targetCount: z.number().int().min(1).max(365).nullish(),
    items: z
      .array(
        z.object({
          id: z.string().optional(),
          title: z.string().trim().min(1).max(300),
          notes: z.string().max(2_000).nullish(),
        }),
      )
      .max(80)
      .optional(),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) return planModeBlocked("upsert_responsibility_routine");
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to save a responsibility routine." };
    }
    try {
      const saved = await saveRoutine(auth.userId, {
        id: input.routineId ?? undefined,
        areaId: input.areaId,
        name: input.name,
        cadence: input.cadence,
        weekday: input.weekday ?? null,
        monthDay: input.monthDay ?? null,
        month: input.month ?? null,
        leadDays: input.leadDays ?? null,
        targetCount: input.targetCount ?? null,
        items: input.items?.map((item) => ({
          id: item.id,
          title: item.title,
          notes: item.notes ?? null,
        })),
      });
      return {
        id: saved.id,
        areaId: saved.areaId,
        name: saved.name,
        cadence: saved.cadence,
        scheduleLabel: formatRoutineSchedule(
          {
            cadence: saved.cadence,
            weekday: saved.weekday,
            monthDay: saved.monthDay,
            month: saved.month,
          },
          saved.leadDays,
        ),
        itemCount: saved.items.length,
      };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not save that responsibility routine.",
      };
    }
  },
});
