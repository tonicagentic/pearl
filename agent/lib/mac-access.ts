import { defineState } from "eve/context";
import type { DynamicContext } from "eve/connections";
import type { ToolContext } from "eve/tools";
import { macBridgeEnabled, type MacGrant } from "@/lib/mac-bridge/contract";
import { privateIntegrationSession } from "./code-connection.ts";
import { isHostedInteractiveTurn } from "./hosted-turn-finish.ts";
import { specialistToolsEnabled, workProfile } from "./work-mode.ts";

export const macModel = defineState<string | null>("pearl.macModel", () => null);
/** Screenshots stay in the session history, so later model calls must accept images. */
export const macScreenshotModel = defineState<string | null>("pearl.macScreenshotModel", () => null);

type MacCtx = DynamicContext | Pick<ToolContext, "session" | "conversation" | "channel">;

export function activeMacGrant(ctx: MacCtx): { userId: string; grant: MacGrant; turnId: string } | null {
  if (!macBridgeEnabled() || !ctx.channel) return null;
  if (!specialistToolsEnabled() || !privateIntegrationSession(ctx) || !isHostedInteractiveTurn(ctx)) return null;
  const profile = workProfile.get();
  if (!profile?.macGrant || !profile.userId) return null;
  return { userId: profile.userId, grant: profile.macGrant, turnId: profile.turnId };
}
