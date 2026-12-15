import { defineTool } from "eve/tools";
import { schedules } from "eve/experimental/schedules";
import { z } from "zod";

import { listAutomations } from "@/lib/automations";
import { requirePrincipalUser } from "#lib/principal.js";

import pearlAutomations from "../schedules/pearl-automations.ts";

/**
 * List the signed-in user's Pearl automations (mirrored Postgres rows that
 * back the Automations UI) plus any unmirrored legacy eve schedules so chat
 * can inspect, manage, or clean them up.
 */
export default defineTool({
  deferred: true,
  description:
    "List the user's scheduled Pearl automations (name, schedule summary, " +
    "instructions, enabled state, notification prefs) as well as any " +
    "unmirrored legacy schedules.",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: "No signed-in user to list automations for." };
    }

    const automations = await listAutomations(auth.userId);
    const mirroredNames = new Set(
      automations.map((row) => row.eveScheduleName),
    );

    const unmirroredSchedules: Array<{
      readonly eveScheduleName: string;
      readonly displayName: string | null;
      readonly state: string;
      readonly expression: unknown;
    }> = [];

    try {
      const client = await schedules(pearlAutomations);
      const page = await client.list({ limit: 100 });
      for (const record of page.data) {
        if (!mirroredNames.has(record.name)) {
          unmirroredSchedules.push({
            eveScheduleName: record.name,
            displayName: record.displayName ?? null,
            state: record.state,
            expression: record.expression,
          });
        }
      }
    } catch {
      // Best-effort reconciliation; mirrored Postgres rows remain authoritative.
    }

    return {
      automations,
      ...(unmirroredSchedules.length > 0 ? { unmirroredSchedules } : {}),
    };
  },
});
