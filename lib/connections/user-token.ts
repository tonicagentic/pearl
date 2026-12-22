import { getToken } from "@vercel/connect";

import {
  connectionConfiguration,
  connectionSubjectForUser,
  isGoogleWorkspaceConnectionId,
  type ConnectionId,
} from "@/lib/connections/catalog";
import { connectionTokenParams } from "@/lib/connections/oauth-scopes";

/**
 * Resolve the signed-in user's OAuth bearer token via Vercel Connect for any
 * configured catalog connection. Tokens remain strictly in server runtime.
 */
export async function getUserConnectionToken(
  id: ConnectionId,
  userId: string,
  options?: {
    readonly forceRefresh?: boolean;
    readonly accountId?: string | null;
  },
): Promise<string> {
  if (isGoogleWorkspaceConnectionId(id)) {
    const { resolveGoogleAccountToken } = await import("@/lib/google/accounts");
    return (
      await resolveGoogleAccountToken(id, userId, options?.accountId, options)
    ).token;
  }
  const config = connectionConfiguration(id);
  if (!config.connector) {
    throw new Error(
      `${config.label} is not configured. Connect ${config.label} in Settings → Connections.`,
    );
  }
  return getToken(
    config.connector,
    {
      subject: connectionSubjectForUser(userId),
      ...connectionTokenParams(id),
    },
    options?.forceRefresh ? { forceRefresh: true } : undefined,
  );
}
