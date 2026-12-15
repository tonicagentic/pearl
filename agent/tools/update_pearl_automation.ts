import { defineTool } from "eve/tools";
import { schedules } from "eve/experimental/schedules";
import { z } from "zod";

import {
  getAutomation,
  normalizeWriteInput,
  toScheduleExpression,
  updateAutomationMirror,
  type PearlAutomationTriggerConfig,
} from "@/lib/automations";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

import {
  automationApprovalDecision,
  isTrustedAutomationUiAuth,
} from "../lib/automation-channel-token.ts";
import pearlAutomations from "../schedules/pearl-automations.ts";

export default defineTool({
  deferred: true,
  description:
    "Update a Pearl automation's name, prompt, schedule, or notification " +
    "prefs. Call list_pearl_automations first to get the automation id. " +
    "Requires user approval in chat.",
  approval: {
    request: ({ session }) => automationApprovalDecision(session),
    prompt: ({ input }) =>
      `Update automation${input.name ? ` "${input.name}"` : ` (${input.id})`}?`,
  },
  inputSchema: z.object({
    id: z.string().min(1).describe("Automation id from list_pearl_automations."),
    eveScheduleName: z
      .string()
      .min(1)
      .optional()
      .describe("Optional eve schedule name; resolved from the automation row when omitted."),
    name: z.string().min(1).max(120).optional(),
    instructions: z.string().min(1).max(20_000).optional(),
    triggerKind: z
      .enum([
        "once",
        "hourly",
        "daily",
        "weekdays",
        "weekly",
        "monthly",
        "annually",
      ])
      .optional(),
    triggerConfig: z.record(z.string(), z.unknown()).optional(),
    timezone: z.string().min(1).max(64).optional(),
    notifyPush: z.boolean().optional(),
    notifyEmail: z.boolean().optional(),
    enabled: z.boolean().optional(),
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
      .optional(),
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
      return { error: planModeBlocked("update_pearl_automation").error };
    }

    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user." };
    }

    try {
      const existing = await getAutomation(auth.userId, input.id);
      if (!existing) {
        return { error: "Automation not found." };
      }

      const eveScheduleName =
        input.eveScheduleName?.trim() || existing.eveScheduleName;

      const fields = normalizeWriteInput(
        {
          name: input.name ?? existing.name,
          instructions: input.instructions ?? existing.instructions,
          triggerKind: input.triggerKind ?? existing.triggerKind,
          triggerConfig: (input.triggerConfig ??
            existing.triggerConfig) as PearlAutomationTriggerConfig,
          timezone: input.timezone ?? existing.timezone,
          notifyPush: input.notifyPush ?? existing.notifyPush,
          notifyEmail: input.notifyEmail ?? existing.notifyEmail,
          enabled: input.enabled ?? existing.enabled,
        },
        {
          notifyPush: existing.notifyPush,
          notifyEmail: existing.notifyEmail,
          enabled: existing.enabled,
        },
      );

      const expression =
        input.expression ??
        toScheduleExpression(
          fields.triggerKind,
          fields.triggerConfig,
          fields.timezone,
        );

      const client = await schedules(pearlAutomations);
      await client.update(eveScheduleName, {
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

      if (fields.enabled) {
        await client.enable(eveScheduleName);
      } else {
        await client.disable(eveScheduleName);
      }

      const automation = await updateAutomationMirror({
        userId: auth.userId,
        id: input.id,
        fields,
      });
      return { automation };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not update the automation.",
      };
    }
  },
});
