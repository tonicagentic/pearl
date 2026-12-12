import type {
  VaultCredentialStatus,
  VaultProviderId,
} from "../../lib/connections/credential-providers";
import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return {
    "content-type": "application/json",
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

async function credentialFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${AGENT_URL}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...authHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401) {
    sessionInvalid();
    throw new Error("Sign in required.");
  }
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: string })
    | null;
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status}).`);
  }
  return data as T;
}

export async function getCredentialConnections(): Promise<
  readonly VaultCredentialStatus[]
> {
  const data = await credentialFetch<{
    credentials: readonly VaultCredentialStatus[];
  }>("/api/connections/credentials");
  return data.credentials ?? [];
}

export async function saveCredentialConnection(
  providerId: VaultProviderId,
  fields: Record<string, string>,
): Promise<VaultCredentialStatus> {
  const data = await credentialFetch<{ credential: VaultCredentialStatus }>(
    "/api/connections/credentials",
    {
      method: "POST",
      body: JSON.stringify({ providerId, fields }),
    },
  );
  return data.credential;
}

export async function deleteCredentialConnection(
  providerId: VaultProviderId,
): Promise<void> {
  await credentialFetch<{ ok: true }>(
    `/api/connections/credentials?providerId=${encodeURIComponent(providerId)}`,
    { method: "DELETE" },
  );
}
