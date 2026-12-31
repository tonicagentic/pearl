import { defineState } from "eve/context";
import type { ToolContext } from "eve/tools";
import type { AgentIntegrationId } from "@/lib/custom-agents/integrations";
import { isBetterAuthUserPrincipal } from "./user-connection.ts";
import type { WorkProfile } from "./work-profile.ts";
import { inlineEnabled } from "./work-profile.ts";

export const workProfile = defineState<WorkProfile | null>("pearl.workProfile", () => null);

/** True on a Code turn, where Code tools are listed directly. */
export function codeModeEnabled() {
  const profile = workProfile.get();
  return profile?.mode === "coder" && profile.sandbox !== "bash" && profile.inline && !profile.plan &&
    !profile.external && inlineEnabled("coder");
}

/** Specialist tools are reachable on any Pearl turn outside Plan mode. */
export function specialistToolsEnabled() {
  const profile = workProfile.get();
  return !!profile && !profile.plan && !profile.external && !profile.fileTurnId;
}

/** A prompt, a client marker, or a previously offered tool is not a grant. */
export async function assertCodeAccess(ctx: ToolContext, provider: AgentIntegrationId = "github") {
  if (workProfile.get()?.sandbox === "bash") {
    throw new Error("Cloud Bash cannot open a native checkout. Start a Cloud Code session for this task.");
  }
  const auth = ctx.session.auth.current;
  if (!specialistToolsEnabled() || !auth?.principalId || !isBetterAuthUserPrincipal(auth)) {
    throw new Error("Code requires an active, signed-in turn outside Plan mode.");
  }
  await assertWorkIntegration(ctx, provider);
}

export async function assertWorkIntegration(ctx: ToolContext, provider: AgentIntegrationId) {
  const profile = workProfile.get();
  const userId = ctx.session.auth.current?.principalId;
  if (!userId || !profile || profile.userId !== userId || profile.plan ||
      profile.external || profile.fileTurnId ||
      (profile.integrations && !profile.integrations.includes(provider))) {
    throw new Error("This integration isn't available for this turn.");
  }
  if (profile.mode === "auto") return;
  const { listBuiltinSpecialistIntegrationAllowlist } = await import("@/lib/builtin-specialists/prefs");
  const allowed = await listBuiltinSpecialistIntegrationAllowlist(userId, profile.mode);
  if (allowed && !allowed.has(provider)) throw new Error(`${provider} is disabled for this mode.`);
}
