import { defineTool } from "eve/tools";
import { schedules } from "eve/experimental/schedules";
import { z } from "zod";

import {
  formatScheduleSummary,
  insertAutomationMirror,
  normalizeWriteInput,
  toScheduleDisplayName,
  toScheduleExpression,
  type PearlAutomationTriggerConfig,
} from "@/lib/automations";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

import {
  automationApprovalDecision,
  isTrustedAutomationUiAuth,
} from "../lib/automation-channel-token.ts";
import pearlAutomations from "../schedules/pearl-automations.ts";

const triggerConfigSchema = z
  .object({
    hour: z.number().int().min(0).max(23).optional(),
    minute: z.number().int().min(0).max(59).optional(),
    startHour: z.number().int().min(0).max(23).optional(),
    endHour: z.number().int().min(0).max(23).optional(),
    weekday: z.number().int().min(0).max(6).optional(),
    dayOfMonth: z.number().int().min(1).max(28).optional(),
    month: z.number().int().min(1).max(12).optional(),
    runAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
      .optional(),
  })
  .optional();

/**
 * Create a Pearl automation (eve dynamic schedule + Postgres UI mirror).
 * Used by both Chat (with HITL approval) and the Automations UI channel
 * (trusted UI bypass via invokeTool).
 */
export default defineTool({
  deferred: true,
  description:
    "Create a scheduled Pearl automation (one-shot or recurring prompt, " +
    "digest, reminder, or web monitor). Writes both the live Vercel Schedule " +
    "and the Automations UI record so it appears in Web and Mobile Automations. " +
    "Requires user approval in chat.",
  approval: {
    request: ({ session }) => automationApprovalDecision(session),
    prompt: ({ input }) => {
      const tz = input.timezone?.trim() || "America/Los_Angeles";
      const summary = formatScheduleSummary(
        input.triggerKind,
        input.triggerConfig as PearlAutomationTriggerConfig | undefined,
        tz,
      );
      return `Create automation "${input.name}"?\nSchedule: ${summary} (${tz})`;
    },
  },
  inputSchema: z.object({
    mirrorId: z.string().uuid().optional(),
    name: z.string().min(1).max(120).describe("Human-readable automation title."),
    instructions: z
      .string()
      .min(1)
      .max(20_000)
      .describe(
        "Full prompt Pearl executes when the schedule fires. For monitors " +
        "that should stay quiet when nothing changed, instruct Pearl to call no_reply.",
      ),
    triggerKind: z.enum([
      "once",
      "hourly",
      "daily",
      "weekdays",
      "weekly",
      "monthly",
      "annually",
    ]),
    triggerConfig: triggerConfigSchema.describe(
      "Schedule timing fields: hour (0-23), minute (0-59), weekday (0=Sun..6=Sat), " +
      "dayOfMonth (1-28), month (1-12), startHour/endHour (hourly), runAt (YYYY-MM-DDTHH:mm for once).",
    ),
    timezone: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe("IANA timezone (defaults to America/Los_Angeles)."),
    notifyPush: z.boolean().optional().describe("Send push notification when a run replies (default true)."),
    notifyEmail: z.boolean().optional().describe("Send email when a run replies (default true)."),
    enabled: z.boolean().optional().describe("Whether the schedule starts active (default true)."),
    expression: z
      .union([
        z.object({
          type: z.literal("single"),
          at: z.string(),
          timezone: z.string(),
        }),
        z.object({
          type: z.literal("cron"),
          cron: z.string(),
          timezone: z.string(),
        }),
      ])
      .optional()
      .describe("Optional explicit eve ScheduleExpression; derived from triggerKind/triggerConfig if omitted."),
  }),
  outputSchema: z.object({
    error: z.string().optional(),
    automation: z.unknown().optional(),
  }),
  async execute(input, ctx) {
    if (
      !isTrustedAutomationUiAuth(ctx.session.auth.current) &&
      isPlanMode()
    ) {
      return { error: planModeBlocked("create_pearl_automation").error };
    }

    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to create an automation for." };
    }

    try {
      const fields = normalizeWriteInput({
        name: input.name,
        instructions: input.instructions,
        triggerKind: input.triggerKind,
        triggerConfig: input.triggerConfig as PearlAutomationTriggerConfig | undefined,
        timezone: input.timezone ?? "America/Los_Angeles",
        notifyPush: input.notifyPush ?? true,
        notifyEmail: input.notifyEmail ?? true,
        enabled: input.enabled ?? true,
      });

      const expression =
        input.expression ??
        toScheduleExpression(
          fields.triggerKind,
          fields.triggerConfig,
          fields.timezone,
        );

      const client = await schedules(pearlAutomations);
      const record = await client.create({
        // Schedule labels reject spaces and most punctuation. The title the
        // user typed stays on the payload and the automation row.
        name: toScheduleDisplayName(fields.name),
        expression,
        payload: {
          name: fields.name,
          instructions: fields.instructions,
          triggerKind: fields.triggerKind,
          triggerConfig: fields.triggerConfig,
          timezone: fields.timezone,
          notifyPush: fields.notifyPush,
          notifyEmail: fields.notifyEmail,
        },
      });

      if (!fields.enabled) {
        await client.disable(record.name);
      }

      const automation = await insertAutomationMirror({
        id: isTrustedAutomationUiAuth(ctx.session.auth.current) ? input.mirrorId : undefined,
        userId: auth.userId,
        fields,
        eveScheduleName: record.name,
      });
      return { automation };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not create the automation.",
      };
    }
  },
});
