import { getDriveUserToken } from "@/lib/connections/tokens";
import { isBetterAuthUserPrincipal } from "./user-connection.js";

export async function resolveDriveToolToken(
  auth:
    | {
        readonly principalType?: string;
        readonly issuer?: string;
        readonly principalId?: string;
      }
    | null
    | undefined,
  accountId?: string | null,
): Promise<
  | { readonly ok: true; readonly userId: string; readonly token: string }
  | { readonly ok: false; readonly error: string }
> {
  if (!auth?.principalId || !isBetterAuthUserPrincipal(auth)) {
    return {
      ok: false,
      error:
        "Sign in with a personal account and connect Google Drive in Settings → Connections.",
    };
  }
  try {
    const token = await getDriveUserToken(auth.principalId, accountId);
    return { ok: true, userId: auth.principalId, token };
  } catch (cause) {
    return {
      ok: false,
      error:
        cause instanceof Error
          ? cause.message
          : "Google Drive token unavailable. Connect Google Drive in Settings → Connections.",
    };
  }
}
