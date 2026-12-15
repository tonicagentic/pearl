import type { AgentIntegrationId } from "@/lib/custom-agents/integrations";

import { customAgentAllowsIntegration } from "./custom-agent-integrations.ts";
import { workProfile } from "./work-mode.ts";

type DynamicCtx = {
  readonly turn?: { readonly id: string } | null;
  readonly session: {
    readonly id: string;
    readonly auth: { readonly current: unknown };
  };
  readonly messages: () => Promise<readonly unknown[]>;
  readonly memo: <T>(
    key: readonly unknown[],
    run: () => Promise<T> | T,
  ) => Promise<T>;
};

/**
 * Shared gate for MCP connections and first-party tools. When a custom agent
 * is active, only its allowlisted integrations pass. Built-in specialists use
 * the same path once the user has saved a connection allowlist.
 */
export async function integrationAllowed(
  ctx: DynamicCtx,
  connectionId: AgentIntegrationId,
): Promise<boolean> {
  // Before the first model request, or inside a child without a root
  // profile, use the legacy resolver. Never cache authorization by message count.
  if (ctx.turn) {
    const profile = workProfile.get();
    if (profile?.turnId === ctx.turn.id && (!profile.external || profile.integrations)) {
      return profile.integrations === null || profile.integrations.includes(connectionId);
    }
  }
  const messages = await ctx.messages();
  return ctx.memo(
    ["custom-agent-integration", ctx.session.id, connectionId, ctx.turn?.id],
    () =>
      customAgentAllowsIntegration({
        auth: ctx.session.auth.current as {
          readonly principalId?: string;
          readonly principalType?: string;
        } | null,
        messages: messages as readonly {
          readonly role: string;
          readonly content: unknown;
          readonly kind?: unknown;
        }[],
        sessionId: ctx.session.id,
        connectionId,
      }),
  );
}
