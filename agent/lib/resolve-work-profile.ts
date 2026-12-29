import { and, eq, or, sql } from "drizzle-orm";
import type { DynamicModelContext } from "eve/models";
import {
  CHAT_ID_MARKER, CUSTOM_AGENT_ID_MARKER, FILE_TURN_MARKER, REMOTE_AGENT_ID_MARKER, WORK_MODE_MARKER,
} from "@/lib/agent-mode-context";
import { getBuiltinSpecialistPrefs } from "@/lib/builtin-specialists/prefs";
import { listCustomAgentIntegrationIds } from "@/lib/custom-agents/config";
import { readMarker } from "@/lib/custom-agents/resolve-active";
import { db, isDatabaseConfigured } from "@/lib/db/client";
import { chat } from "@/lib/db/schema";
import { normalizeWorkMode } from "@/lib/work-mode";
import { MAC_GRANT_MARKER, macBridgeEnabled } from "@/lib/mac-bridge/contract";
import { claimMacGrant } from "@/lib/mac-bridge/store";
import { isHostedInteractiveTurn } from "./hosted-turn-finish.ts";
import { updateTurnBudget } from "./turn-budget.ts";
import { isBetterAuthUserPrincipal } from "./user-connection.ts";
import { latestUserTextFromMessages } from "./lane-tools.ts";
import { principalUserId } from "./principal.ts";
import { readTurnClientIntent } from "./turn-context.ts";
import { workProfile } from "./work-mode.ts";
import { inlineEnabled, selectWorkMode, type WorkProfile } from "./work-profile.ts";

async function ownedChat(userId: string, sessionId: string, chatId: string | null) {
  // Cold creates can reach eve before the client binds the writer. A bound
  // writer always takes precedence over an arbitrary chat marker.
  const bound = sql`${chat.eveSession}->>'sessionId' = ${sessionId}`;
  const unbound = chatId
    ? and(eq(chat.id, chatId), sql`${chat.eveSession} is null`)
    : undefined;
  const [row] = await db
    .select({ mode: chat.workMode, custom: chat.customAgentId, remote: chat.remoteAgentId })
    .from(chat)
    .where(and(eq(chat.userId, userId), or(bound, unbound)))
    .orderBy(sql`(${bound}) desc nulls last`)
    .limit(1);
  return row ?? null;
}

/** Only the model resolver reads the policy. eve memo keys aren't shared
 * between mounted definitions; the remaining definitions read session state. */
export async function resolveWorkProfile(
  ctx: DynamicModelContext,
  messages: Awaited<ReturnType<DynamicModelContext["messages"]>>,
): Promise<WorkProfile> {
  const prior = workProfile.get();
  const turnId = ctx.turn?.id ?? "";
  const userId = principalUserId(ctx.session.auth.current);
  // Pin changes while an approval is open belong to the next turn. The
  // execution gates still check current grants when the user approves.
  if (turnId && prior?.turnId === turnId && prior.userId === userId) return prior;
  const intent = readTurnClientIntent(messages);
  const fileTurnId = readMarker(messages, FILE_TURN_MARKER);
  if (fileTurnId && userId) {
    // Editing source in Files is not an instruction to open a cloud computer.
    const profile: WorkProfile = {
      turnId, userId, fileTurnId, mode: "auto", external: false, plan: intent.mode === "plan",
      inline: false, instructions: "", integrations: [],
    };
    workProfile.update(() => profile);
    return profile;
  }
  const chatId = readMarker(messages, CHAT_ID_MARKER);
  const custom = readMarker(messages, CUSTOM_AGENT_ID_MARKER);
  const remote = readMarker(messages, REMOTE_AGENT_ID_MARKER);
  const persisted = !!userId && isDatabaseConfigured();
  const row = persisted
    ? await ctx.memo(["work-chat", userId, ctx.session.id, turnId, chatId],
        () => ownedChat(userId, ctx.session.id, chatId))
    : null;
  const external = Boolean(custom || remote || row?.custom || row?.remote);
  const pin = normalizeWorkMode(row?.mode ?? (
    intent.ephemeral || !persisted ? readMarker(messages, WORK_MODE_MARKER) : null
  ));
  const previous = prior && prior.userId === userId && !prior.external ? prior.mode : "auto";
  const mode = external ? "auto" : selectWorkMode(pin, latestUserTextFromMessages(messages), previous);
  const profile: WorkProfile = {
    turnId, userId, mode, external, plan: intent.mode === "plan",
    inline: inlineEnabled(mode), instructions: "", integrations: null,
  };
  if (row?.custom) {
    const id = row.custom;
    profile.integrations = await ctx.memo(["work-custom", userId, turnId, id],
      () => listCustomAgentIntegrationIds(id));
  } else if (mode !== "auto" && userId && isDatabaseConfigured()) {
    const prefs = await ctx.memo(["work-prefs", userId, turnId, mode],
      () => getBuiltinSpecialistPrefs(userId, mode));
    profile.instructions = prefs.instructions.trim();
    if (prefs.integrationsConfigured) profile.integrations = prefs.integrations;
  }
  if (macBridgeEnabled() && row && userId && turnId && !external && !profile.plan && !intent.ephemeral &&
      isBetterAuthUserPrincipal(ctx.session.auth.current) && isHostedInteractiveTurn(ctx) &&
      ctx.conversation?.space?.type !== "shared") {
    const grantId = readMarker(messages, MAC_GRANT_MARKER);
    if (grantId) {
      const grant = await ctx.memo(["mac-grant", userId, ctx.session.id, turnId, grantId],
        () => claimMacGrant(userId, grantId, ctx.session.id, turnId).catch(() => null));
      if (grant) {
        profile.macGrant = grant;
        updateTurnBudget({ type: "mac_access", turnId });
      }
    }
    if (!profile.macGrant && prior?.userId === userId && (prior.macGrant || prior.macAccessEnded)) {
      profile.macAccessEnded = true;
    }
  }
  workProfile.update(() => profile);
  return profile;
}
