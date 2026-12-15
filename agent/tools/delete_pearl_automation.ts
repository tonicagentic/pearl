import { defineTool } from "eve/tools";
import { schedules } from "eve/experimental/schedules";
import { z } from "zod";

import { deleteAutomationMirror, getAutomation } from "@/lib/automations";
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
    "Delete a Pearl automation and its live schedule. Pass id (from " +
    "list_pearl_automations) or eveScheduleName for an unmirrored legacy " +
    "schedule. Requires user approval in chat.",
  approval: {
    request: ({ session }) => automationApprovalDecision(session),
    prompt: ({ input }) =>
      `Delete automation (${input.id ?? input.eveScheduleName ?? "unknown"})?`,
  },
  inputSchema: z.object({
    id: z
      .string()
      .min(1)
      .optional()
      .describe("Automation id from list_pearl_automations."),
    eveScheduleName: z
      .string()
      .min(1)
      .optional()
      .describe("Optional eve schedule name; required only for unmirrored legacy schedules."),
  }),
  outputSchema: z.object({
    error: z.string().optional(),
    ok: z.boolean().optional(),
  }),
  async execute(input, ctx) {
    if (
      !isTrustedAutomationUiAuth(ctx.session.auth.current) &&
      isPlanMode()
    ) {
      return { error: planModeBlocked("delete_pearl_automation").error };
    }

    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user." };
    }

    try {
      const id = input.id?.trim();
      let eveScheduleName = input.eveScheduleName?.trim();

      if (id && !eveScheduleName) {
        const existing = await getAutomation(auth.userId, id);
        if (!existing) return { error: "Automation not found." };
        eveScheduleName = existing.eveScheduleName;
      }

      if (!eveScheduleName) {
        return { error: "Provide an automation id or eveScheduleName." };
      }

      const client = await schedules(pearlAutomations);
      await client.delete(eveScheduleName);

      if (id) {
        const ok = await deleteAutomationMirror({
          userId: auth.userId,
          id,
        });
        if (!ok) return { error: "Automation not found." };
      }

      return { ok: true };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Could not delete the automation.",
      };
    }
  },
});
