import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { patchUserProfile, ProfileConflictError } from "@/lib/db/profile";
import { groundedProfileEdit, profileApprovalPrompt, profileNeedsApproval } from "@/lib/profile/chat";
import { MAX_PROFILE_NOTES_LENGTH, PROFILE_FIELDS, ProfileValidationError } from "@/lib/profile/validation";
import { latestUserTextFromMessages } from "../lib/lane-tools.ts";
import { isEphemeralTurn, isPlanMode, readTurnClientIntent } from "../lib/turn-context.ts";
import { getProfileForPrincipal, profileCaller, profileOwner } from "../lib/user-profile.ts";

const schema = z.object({
  field: z.enum(PROFILE_FIELDS),
  value: z.string().trim().min(1).max(MAX_PROFILE_NOTES_LENGTH).nullable()
    .describe("Exact stated value, YYYY-MM-DD for birthdate, or null for an explicit clear."),
  expected: z.string().min(1).max(MAX_PROFILE_NOTES_LENGTH).nullable()
    .describe("Current value from get_profile for just this field, null when empty."),
}).strict();

const clarify = "Ask for a clear first-person Profile change. Birthdays need an unambiguous day, month and year. Do not save to memory.";
const unavailable = "Profile edits are unavailable in this chat.";
const conflict = "Profile changed. Do not retry or save to memory; ask the user to review.";

export default defineDynamic(async frame => {
  if (!profileCaller(frame) || !frame.turn) return null;
  const messages = await frame.messages();
  const intent = readTurnClientIntent(messages);
  if (intent.ephemeral || intent.mode === "plan") return null;
  // Ground the call in the turn's original user input, not recalled snippets,
  // model-provided evidence, a prior message, or text from a file/tool.
  const [part] = frame.turn.input;
  const statement = frame.turn.input.length === 1 && part?.kind === "text" ? part.text.trim() : "";

  return defineTool({
    availableInSubagents: false,
    description:
      "Change one Profile field only from a direct first-person statement in this turn. " +
      "Read its current value with get_profile first. Never guess a date, name or home. " +
      "Automatic for an empty name or home city; eve requests approval for all other changes. " +
      "Tell the user what was saved only on success. Never duplicate in memory.",
    inputSchema: schema,
    approval: {
      async request(ctx) {
        const edit = ctx.toolInput;
        try {
          if (!edit || !groundedProfileEdit(edit, statement)) return { type: "denied", reason: clarify };
          const owner = await profileOwner(ctx, messages, true);
          if (!owner) return { type: "denied", reason: unavailable };
          const { profile } = await getProfileForPrincipal(owner, [edit.field]);
          const prior = profile[edit.field] ?? null;
          if (prior === edit.value) return "not-applicable";
          if (prior !== edit.expected) return { type: "denied", reason: conflict };
          return profileNeedsApproval(edit) ? "user-approval" : "not-applicable";
        } catch (error) {
          return { type: "denied", reason: error instanceof ProfileValidationError ? clarify : unavailable };
        }
      },
      prompt: ({ input }) => profileApprovalPrompt(input),
    },
    async execute(edit, ctx) {
      try {
        if (isPlanMode() || isEphemeralTurn()) return { success: false, error: unavailable };
        if (latestUserTextFromMessages(ctx.messages) !== statement || !groundedProfileEdit(edit, statement)) {
          return { success: false, error: clarify };
        }
        const owner = await profileOwner(ctx, ctx.messages, true);
        if (!owner) return { success: false, error: unavailable };
        const { field, value, expected } = edit;
        const { profile } = await getProfileForPrincipal(owner, [field]);
        const prior = profile[field] ?? null;
        if (prior === value) return { success: true, changed: {} };
        if (prior !== expected) return { success: false, error: conflict };
        const responder = ctx.approval?.responder;
        if (profileNeedsApproval(edit) && (!responder || responder.principalId !== owner.principalId ||
            responder.principalType !== owner.principalType || responder.issuer !== owner.issuer ||
            responder.authenticator !== owner.authenticator)) {
          return { success: false, error: "This Profile change needs your approval." };
        }
        ctx.abortSignal.throwIfAborted();
        await patchUserProfile(owner.principalId, { [field]: value }, { [field]: expected });
        return { success: true, changed: { [field]: value } };
      } catch (error) {
        return { success: false, error: error instanceof ProfileConflictError ? conflict
          : error instanceof ProfileValidationError ? clarify : "Could not update Profile. Do not retry or save to memory." };
      }
    },
  });
});
