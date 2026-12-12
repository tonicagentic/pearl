import {
  VAULT_PROVIDER_SPECS,
  type VaultProviderId,
} from "@/lib/connections/credential-providers";
import {
  readUserConnectorSecret,
  type CredentialFields,
} from "@/lib/connections/credentials-store";

import { isBetterAuthUserPrincipal } from "./user-connection.js";

type AuthPrincipal =
  | {
      readonly principalType?: string;
      readonly issuer?: string;
      readonly principalId?: string;
    }
  | null
  | undefined;

export async function resolveVaultToolCredentials(
  providerId: VaultProviderId,
  auth: AuthPrincipal,
): Promise<
  | { readonly ok: true; readonly userId: string; readonly fields: CredentialFields }
  | { readonly ok: false; readonly error: string }
> {
  const label = VAULT_PROVIDER_SPECS[providerId].label;
  if (!auth?.principalId || !isBetterAuthUserPrincipal(auth)) {
    return {
      ok: false,
      error: `Sign in with a personal account and connect ${label} in Settings → Connections.`,
    };
  }
  try {
    const fields = await readUserConnectorSecret(auth.principalId, providerId);
    if (!fields) {
      return {
        ok: false,
        error: `${label} is not connected. Add your ${label} credentials in Settings → Connections.`,
      };
    }
    return { ok: true, userId: auth.principalId, fields };
  } catch (cause) {
    return {
      ok: false,
      error:
        cause instanceof Error
          ? cause.message
          : `Could not read ${label} credentials.`,
    };
  }
}

/** Check whether the current session user has connected a vault provider. */
export async function userHasVaultCredential(
  providerId: VaultProviderId,
  auth: AuthPrincipal,
): Promise<boolean> {
  if (!auth?.principalId || !isBetterAuthUserPrincipal(auth)) return false;
  try {
    const fields = await readUserConnectorSecret(auth.principalId, providerId);
    return fields !== null;
  } catch {
    return false;
  }
}
