import {
  connectionConfiguration,
  type ConnectionId,
} from "@/lib/connections/catalog";
import { getUserConnectionToken } from "@/lib/connections/user-token";

import { isBetterAuthUserPrincipal } from "./user-connection.js";

export async function resolveConnectionToolToken(
  id: ConnectionId,
  auth:
    | {
        readonly principalType?: string;
        readonly issuer?: string;
        readonly principalId?: string;
      }
    | null
    | undefined,
  options?: {
    readonly accountId?: string | null;
    readonly forceRefresh?: boolean;
  },
): Promise<
  | { readonly ok: true; readonly userId: string; readonly token: string }
  | { readonly ok: false; readonly error: string }
> {
  const label = connectionConfiguration(id).label;
  if (!auth?.principalId || !isBetterAuthUserPrincipal(auth)) {
    return {
      ok: false,
      error: `Sign in with a personal account and connect ${label} in Settings → Connections.`,
    };
  }
  try {
    const token = await getUserConnectionToken(id, auth.principalId, options);
    return { ok: true, userId: auth.principalId, token };
  } catch (cause) {
    return {
      ok: false,
      error:
        cause instanceof Error
          ? cause.message
          : `${label} is not connected. Connect ${label} in Settings → Connections.`,
    };
  }
}
