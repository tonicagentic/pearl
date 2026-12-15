import { and, eq, isNotNull, notExists, or, sql } from "drizzle-orm";
import type { SessionFrame, ToolContext } from "eve/tools";
import { CHAT_ID_MARKER, CUSTOM_AGENT_ID_MARKER, REMOTE_AGENT_ID_MARKER } from "@/lib/agent-mode-context";
import { readMarker } from "@/lib/custom-agents/resolve-active";
import { db } from "@/lib/db/client";
import { chat, user, userProfile } from "@/lib/db/schema";
import { decryptNullableUserField, getUserDataKeyIfPresent } from "@/lib/crypto/user-envelope";
import { ageYearsFromBirthdate, type ProfileField } from "@/lib/profile/validation";
import { readTurnClientIntent } from "./turn-context.ts";

/**
 * Structural subset of eve's session principal for profile tools.
 */
export type ProfilePrincipal =
  | {
      readonly principalId: string;
      readonly principalType: string;
      readonly attributes?: Readonly<Record<string, string | readonly string[]>>;
    }
  | null
  | undefined;

type ProfileContext = Pick<SessionFrame, "session" | "conversation">;

export function profileCaller(ctx: ProfileContext) {
  const { current, initiator } = ctx.session.auth;
  if (ctx.session.parent || ctx.session.schedule || ctx.conversation?.space?.type === "shared" ||
      ctx.conversation?.audience === "public" || current?.principalType !== "user" ||
      !current.principalId || (initiator && initiator.principalId !== current.principalId)) return null;
  if ((current.authenticator === "better-auth" && current.issuer === "better-auth") ||
      (current.authenticator === "password" && current.issuer === "eve-chat-template")) return current;
  return null;
}

/** Client markers can deny access, never grant it. Also check the durable chat
 * association and reject better-auth guest users (also principalType=user). */
export async function profileOwner(ctx: ProfileContext, messages: ToolContext["messages"], write = false) {
  const caller = profileCaller(ctx);
  if (!caller) return null;
  const intent = readTurnClientIntent(messages);
  if (intent.ephemeral || (write && intent.mode === "plan") ||
      readMarker(messages, CUSTOM_AGENT_ID_MARKER) || readMarker(messages, REMOTE_AGENT_ID_MARKER)) return null;
  const chatId = readMarker(messages, CHAT_ID_MARKER);
  const external = db.select({ id: chat.id }).from(chat).where(and(
    eq(chat.userId, caller.principalId),
    or(chatId ? eq(chat.id, chatId) : undefined, sql`${chat.eveSession} ->> 'sessionId' = ${ctx.session.id}`),
    or(isNotNull(chat.customAgentId), isNotNull(chat.remoteAgentId)),
  ));
  const [owner] = await db.select({ id: user.id }).from(user).where(and(
    eq(user.id, caller.principalId), eq(user.isAnonymous, false), notExists(external),
  )).limit(1);
  return owner ? caller : null;
}

export type ProfileReadField = ProfileField | "ageYears";

/** Project only requested columns. Asking for age never returns the birthdate. */
export async function getProfileForPrincipal(
  principal: ProfilePrincipal,
  fields: readonly ProfileReadField[] = ["displayName"],
) {
  if (principal?.principalType !== "user" || !principal.principalId) {
    throw new Error("Sign in to read your identity profile.");
  }
  const columns = Object.fromEntries(fields.map(field => {
    const key = field === "ageYears" ? "birthdate" : field;
    return [key, userProfile[key]];
  }));
  const [row] = await db.select(columns).from(userProfile)
    .where(eq(userProfile.userId, principal.principalId)).limit(1);
  const profile: Partial<Record<ProfileReadField, string | number>> = {};
  if (row) {
    for (const field of fields) {
      const value = field === "ageYears" ? ageYearsFromBirthdate(row.birthdate)
        : field === "healthNotes" && row.healthNotes
          ? decryptNullableUserField(row.healthNotes, await getUserDataKeyIfPresent(principal.principalId))
          : row[field];
      if (value != null && value !== "") profile[field] = value;
    }
  }
  return { found: Object.keys(profile).length > 0, profile };
}
