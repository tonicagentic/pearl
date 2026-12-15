import { defineTool } from "eve/tools";
import { schedules } from "eve/experimental/schedules";
import { z } from "zod";

import { getAutomation, setAutomationEnabled } from "@/lib/automations";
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
    "Enable or pause a Pearl automation schedule. Call list_pearl_automations " +
    "first to get the automation id. Requires user approval in chat.",
  approval: {
    request: ({ session }) => automationApprovalDecision(session),
    prompt: ({ input }) =>
      `${input.enabled ? "Enable" : "Pause"} automation (${input.id})?`,
  },
  inputSchema: z.object({
    id: z.string().min(1).describe("Automation id from list_pearl_automations."),
    eveScheduleName: z
      .string()
      .min(1)
      .optional()
      .describe("Optional eve schedule name; resolved from the automation row when omitted."),
    enabled: z.boolean(),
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
      return { error: planModeBlocked("set_pearl_automation_enabled").error };
    }

    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user." };
    }

    try {
      let eveScheduleName = input.eveScheduleName?.trim();
      if (!eveScheduleName) {
        const existing = await getAutomation(auth.userId, input.id);
        if (!existing) return { error: "Automation not found." };
        eveScheduleName = existing.eveScheduleName;
      }

      const client = await schedules(pearlAutomations);
      if (input.enabled) {
        await client.enable(eveScheduleName);
      } else {
        await client.disable(eveScheduleName);
      }
      const automation = await setAutomationEnabled({
        userId: auth.userId,
        id: input.id,
        enabled: input.enabled,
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
