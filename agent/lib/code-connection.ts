import { defineMcpClientConnection, type DynamicContext, type McpClientConnectionDefinition } from "eve/connections";
import type { ToolContext } from "eve/tools";

import { requireCoderUserId } from "@/lib/coder/principal";
import { specialistToolsEnabled, workProfile } from "./work-mode.ts";

type Provider = "github" | "vercel" | "expo" | "neon" | "betterstack";
type SessionCtx = DynamicContext | Pick<ToolContext, "session" | "conversation">;

/** A private, signed-in root session whose work profile belongs to this turn. */
export function privateIntegrationSession(ctx: SessionCtx, provider?: Provider): boolean {
  if (ctx.session.parent || ctx.conversation?.space?.type === "shared") return false;
  const auth = requireCoderUserId(ctx.session.auth.current);
  const profile = workProfile.get();
  const turn = "turn" in ctx ? ctx.turn : ctx.session.turn;
  return "userId" in auth && profile?.userId === auth.userId &&
    profile.turnId === turn?.id &&
    (!provider || !profile.integrations || profile.integrations.includes(provider));
}

export function inlineCodeSession(ctx: SessionCtx, provider?: Provider): boolean {
  return workProfile.get()?.sandbox !== "bash" && specialistToolsEnabled() && privateIntegrationSession(ctx, provider);
}

/** MCP calls have no authored execute callback. Recheck access at the policy boundary. */
export function codeConnection(
  provider: Provider,
  connection: McpClientConnectionDefinition,
  allowed: (ctx: SessionCtx, provider: Provider) => boolean = inlineCodeSession,
) {
  const { approval } = connection;
  if (!approval) throw new Error("Code connections require an approval policy.");
  const policy = typeof approval === "function" ? { request: approval } : approval;
  return defineMcpClientConnection({
    ...connection,
    approval: {
      ...policy,
      request: async (ctx) => {
        if (!allowed(ctx, provider)) return "denied";
        const mode = workProfile.get()?.mode ?? "auto";
        if (mode !== "auto") {
          const { listBuiltinSpecialistIntegrationAllowlist } = await import("@/lib/builtin-specialists/prefs");
          const saved = await listBuiltinSpecialistIntegrationAllowlist(
            ctx.session.auth.current!.principalId, mode,
          );
          if (saved && !saved.has(provider)) return "denied";
        }
        return policy.request(ctx);
      },
    },
  });
}
