import { defineMcpClientConnection, type DynamicContext, type McpClientConnectionDefinition } from "eve/connections";
import type { ToolContext } from "eve/tools";

import { requireCoderUserId } from "@/lib/coder/principal";
import { codeModeEnabled, workProfile } from "./work-mode.ts";

type Provider = "github" | "vercel" | "expo" | "neon" | "betterstack";

export function inlineCodeSession(
  ctx: DynamicContext | Pick<ToolContext, "session" | "conversation">,
  provider?: Provider,
): boolean {
  if (ctx.session.parent || ctx.conversation?.space?.type === "shared" || !codeModeEnabled()) {
    return false;
  }
  const auth = requireCoderUserId(ctx.session.auth.current);
  const profile = workProfile.get();
  const turn = "turn" in ctx ? ctx.turn : ctx.session.turn;
  return "userId" in auth && profile?.userId === auth.userId &&
    profile.turnId === turn?.id &&
    (!provider || !profile.integrations || profile.integrations.includes(provider));
}

/** MCP calls have no authored execute callback. Recheck mode at the policy boundary. */
export function codeConnection(provider: Provider, connection: McpClientConnectionDefinition) {
  const { approval } = connection;
  if (!approval) throw new Error("Code connections require an approval policy.");
  const policy = typeof approval === "function" ? { request: approval } : approval;
  return defineMcpClientConnection({
    ...connection,
    approval: {
      ...policy,
      request: async (ctx) => {
        if (!inlineCodeSession(ctx, provider)) return "denied";
        const { listBuiltinSpecialistIntegrationAllowlist } = await import("@/lib/builtin-specialists/prefs");
        const allowed = await listBuiltinSpecialistIntegrationAllowlist(
          ctx.session.auth.current!.principalId, "coder",
        );
        if (allowed && !allowed.has(provider)) return "denied";
        return policy.request(ctx);
      },
    },
  });
}
