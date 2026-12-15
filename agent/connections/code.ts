import { defineDynamic, type DynamicConnectionDefinition } from "eve/connections";

import { codeConnection, inlineCodeSession } from "../lib/code-connection.ts";
import { integrationAllowed } from "../lib/gate-integration.ts";
import { betterStackConnection } from "../subagents/coder/connections/betterstack.ts";
import { expoConnection } from "../subagents/coder/connections/expo.ts";
import { neonConnection } from "../subagents/coder/connections/neon.ts";

// Vercel switches capabilities in its existing registration; Sentry and
// PostHog already have the same write policies on the root.
const connections = {
  expo: expoConnection,
  neon: neonConnection,
  betterstack: betterStackConnection,
};

export default defineDynamic(async (ctx) => {
  if (!inlineCodeSession(ctx)) return null;
  const enabled: Record<string, DynamicConnectionDefinition> = {};
  for (const provider of Object.keys(connections) as (keyof typeof connections)[]) {
    const connection = connections[provider](ctx);
    if (connection && inlineCodeSession(ctx, provider) && await integrationAllowed(ctx, provider)) {
      enabled[provider] = codeConnection(provider, connection);
    }
  }
  return Object.keys(enabled).length ? enabled : null;
});
