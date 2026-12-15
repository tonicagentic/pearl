import { defineTool } from "eve/tools";
import { z } from "zod";
import { PROFILE_FIELDS } from "@/lib/profile/validation";
import { getProfileForPrincipal, profileOwner } from "../lib/user-profile.ts";

/**
 * Read the signed-in user's structured identity profile.
 *
 * @remarks
 * Call when clothing fit, sizing, health advice, home context, or other
 * identity details matter — not every turn. Scoped to
 * `ctx.session.auth.current`. Empty / missing profile returns `found: false`.
 */
export default defineTool({
  availableInSubagents: false,
  description:
    "Read only the relevant Profile fields for this user (default displayName). " +
    "Use ageYears for age; request birthdate and healthNotes only when specifically needed. " +
    "Missing fields are empty. Current Profile overrides old chats and memory.",
  inputSchema: z.object({
    fields: z.array(z.enum([...PROFILE_FIELDS, "ageYears"])).min(1).max(PROFILE_FIELDS.length + 1).optional(),
  }).strict(),
  async execute({ fields }, ctx) {
    try {
      const owner = await profileOwner(ctx, ctx.messages);
      if (!owner) return { success: false, error: "Profile is unavailable in this chat." };
      const result = await getProfileForPrincipal(owner, fields);
      return {
        success: true as const,
        ...result,
      };
    } catch {
      return { success: false, error: "Could not load profile." };
    }
  },
});
