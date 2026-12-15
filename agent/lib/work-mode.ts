import { defineState } from "eve/context";
import type { ToolContext } from "eve/tools";
import type { AgentIntegrationId } from "@/lib/custom-agents/integrations";
import { isBetterAuthUserPrincipal } from "./user-connection.ts";
import type { WorkProfile } from "./work-profile.ts";
import { inlineEnabled } from "./work-profile.ts";

export const workProfile = defineState<WorkProfile | null>("pearl.workProfile", () => null);

export function codeModeEnabled() {
  const profile = workProfile.get();
  return profile?.mode === "coder" && profile.inline && !profile.plan &&
    !profile.external && inlineEnabled("coder");
}

/** A prompt, a client marker, or a previously offered tool is not a grant. */
export async function assertCodeAccess(ctx: ToolContext, provider: AgentIntegrationId = "github") {
  const auth = ctx.session.auth.current;
  if (!codeModeEnabled() || !auth?.principalId || !isBetterAuthUserPrincipal(auth)) {
    throw new Error("Code requires an active, signed-in Code turn outside Plan mode.");
  }
  await assertWorkIntegration(ctx, provider);
}

export async function assertWorkIntegration(ctx: ToolContext, provider: AgentIntegrationId) {
  const profile = workProfile.get();
  const userId = ctx.session.auth.current?.principalId;
  if (!userId || !profile?.inline || profile.userId !== userId || profile.plan ||
      profile.external || profile.mode === "auto" || profile.mode === "updates" ||
      (profile.integrations && !profile.integrations.includes(provider))) {
    throw new Error("This integration isn't available for this turn.");
  }
  const { listBuiltinSpecialistIntegrationAllowlist } = await import("@/lib/builtin-specialists/prefs");
  const allowed = await listBuiltinSpecialistIntegrationAllowlist(userId, profile.mode);
  if (allowed && !allowed.has(provider)) throw new Error(`${provider} is disabled for this mode.`);
}
