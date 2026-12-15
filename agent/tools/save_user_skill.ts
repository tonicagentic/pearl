import { defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import {
  createUserSkill,
  getUserSkillBySlug,
  updateUserSkill,
} from "@/lib/db/skills";
import { requirePrincipalUser } from "#lib/principal.js";
import { isEphemeralTurn, isPlanMode, planModeBlocked } from "#lib/turn-context.js";

function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/**
 * Create or update a user Specialty (reusable workflow) after confirmation.
 * Surfaces in Activity via AUDITED_TOOL_LABELS on save_user_skill.
 */
export default defineTool({
  deferred: true,
  approval: once(),
  description:
    "Save a reusable Specialty (user skill) capturing a multi-step workflow " +
    "the user just completed. Gate behind confirmation (or an explicit " +
    '"remember how we did this"). Prefer updating an existing slug when ' +
    "refining a known Specialty.",
  inputSchema: z.object({
    title: z.string().min(1).max(120),
    slug: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .optional()
      .describe("Optional kebab-case slug; derived from title when omitted."),
    description: z
      .string()
      .min(1)
      .max(400)
      .describe("One-line summary shown in Specialties lists."),
    body: z
      .string()
      .min(1)
      .max(20_000)
      .describe("Markdown procedure Pearl should follow next time."),
    triggerHint: z
      .string()
      .max(240)
      .optional()
      .describe("When to offer/load this Specialty (appended to description)."),
  }),
  async execute(input, ctx) {
    if (isPlanMode()) {
      return planModeBlocked("save_user_skill");
    }
    if (isEphemeralTurn()) {
      return {
        success: false as const,
        error: "Ephemeral chat mode is active — saving Specialties is disabled.",
      };
    }

    const auth = await requirePrincipalUser(ctx.session.auth.current);
    if ("error" in auth) {
      return { success: false as const, error: auth.error };
    }

    const slug = input.slug?.trim() || slugify(input.title);
    if (!slug) {
      return { success: false as const, error: "Could not derive a slug." };
    }

    const description = input.triggerHint
      ? `${input.description.trim()}\n\nTrigger: ${input.triggerHint.trim()}`
      : input.description.trim();

    try {
      const existing = await getUserSkillBySlug(auth.userId, slug);
      if (existing) {
        const updated = await updateUserSkill(auth.userId, existing.id, {
          title: input.title.trim(),
          description,
          markdown: input.body.trim(),
          source: "custom",
        });
        return {
          success: true as const,
          action: "updated" as const,
          skillId: updated.id,
          slug: updated.slug,
          title: updated.title,
        };
      }

      const created = await createUserSkill(auth.userId, {
        slug,
        title: input.title.trim(),
        description,
        markdown: input.body.trim(),
        source: "custom",
        enabled: true,
      });
      return {
        success: true as const,
        action: "created" as const,
        skillId: created.id,
        slug: created.slug,
        title: created.title,
      };
    } catch (error) {
      return {
        success: false as const,
        error:
          error instanceof Error ? error.message : "Could not save Specialty.",
      };
    }
  },
});
