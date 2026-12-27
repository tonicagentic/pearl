import { defineDynamic, type DynamicConnectionDefinition } from "eve/connections";

import { codeConnection, privateIntegrationSession } from "../lib/code-connection.ts";
import { integrationAllowed } from "../lib/gate-integration.ts";
import { toolsAvailable } from "../lib/lane-state.ts";
import { betterStackConnection } from "../lib/coder/connections/betterstack.ts";
import { expoConnection } from "../lib/coder/connections/expo.ts";
import { neonConnection } from "../lib/coder/connections/neon.ts";

// Vercel switches capabilities in its existing registration; Sentry and
// PostHog already have the same write policies on the root.
const connections = {
  expo: expoConnection,
  neon: neonConnection,
  betterstack: betterStackConnection,
};

export default defineDynamic(async (ctx) => {
  if (!privateIntegrationSession(ctx) || !toolsAvailable()) return null;
  const enabled: Record<string, DynamicConnectionDefinition> = {};
  for (const provider of Object.keys(connections) as (keyof typeof connections)[]) {
    const connection = connections[provider](ctx);
    if (connection && privateIntegrationSession(ctx, provider) && await integrationAllowed(ctx, provider)) {
      enabled[provider] = codeConnection(provider, connection, privateIntegrationSession);
    }
  }
  return Object.keys(enabled).length ? enabled : null;
});
