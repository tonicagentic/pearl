import { defineTool } from "eve/tools";
import { z } from "zod";

import { upsertActionCard } from "@/lib/feed/upsert-action-card";
import { requirePrincipalUser } from "#lib/principal.js";
import { isPlanMode, planModeBlocked } from "#lib/turn-context.js";

/**
 * Schedule a proactive Feed Action Card for later (or immediately).
 * Prefer this over dumping multi-step follow-ups into chat at once.
 */
export default defineTool({
  deferred: true,
  description:
    "Create or update a one-tap Action Card on the user's Feed. Use for " +
    "paced follow-ups (e.g. a check-in card the morning of an event) instead " +
    "of dumping everything into chat. Cards are deduplicated by dedupeKey.",
  inputSchema: z.object({
    title: z.string().min(1).max(160),
    summary: z.string().max(500).optional(),
    ctaLabel: z.string().min(1).max(40).default("Open"),
    prompt: z
      .string()
      .min(1)
      .max(4000)
      .describe("Exact user message Pearl should run when the card is tapped."),
    source: z
      .enum(["gmail", "calendar", "finance", "reminder", "agent", "automation"])
      .default("agent"),
    dedupeKey: z
      .string()
      .min(1)
      .max(200)
      .describe("Stable id so re-runs update the same card instead of duplicating."),
    scheduledFor: z
      .string()
      .datetime()
      .optional()
      .describe("ISO datetime when the card should appear. Omit for immediate."),
    expiresAt: z.string().datetime().optional(),
    payloadJson: z.record(z.string(), z.unknown()).optional(),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("schedule_action_card");
    }
    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { error: auth.error };
    }

    const card = await upsertActionCard(auth.userId, {
      source: input.source,
      title: input.title.trim(),
      summary: input.summary?.trim() || null,
      ctaLabel: input.ctaLabel.trim() || "Open",
      prompt: input.prompt.trim(),
      payloadJson: input.payloadJson ?? {},
      scheduledFor: input.scheduledFor
        ? new Date(input.scheduledFor)
        : null,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      chatId: ctx.session.id ?? null,
      dedupeKey: input.dedupeKey.trim(),
    });

    return {
      success: true as const,
      cardId: card.id,
      status: card.status,
      scheduledFor: card.scheduledFor?.toISOString() ?? null,
    };
  },
});
