// Built-in specialist prefs: /api/builtin-specialists/[slug]/prefs

import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";

export type BuiltinSpecialistPrefsDto = {
  readonly slug: string;
  readonly instructions: string;
  readonly integrationsConfigured: boolean;
  readonly integrations: readonly string[];
};

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return {
    "content-type": "application/json",
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

async function readError(response: Response): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
  };
  return body.error ?? `Request failed (${response.status}).`;
}

function handleAuth(response: Response): void {
  if (response.status === 401) {
    sessionInvalid();
  }
}

export async function fetchBuiltinSpecialistPrefs(
  slug: string,
): Promise<BuiltinSpecialistPrefsDto> {
  const response = await fetch(
    `${AGENT_URL}/api/builtin-specialists/${encodeURIComponent(slug)}/prefs`,
    { headers: authHeaders() },
  );
  handleAuth(response);
  if (!response.ok) {
    throw new Error(await readError(response));
  }
  const body = (await response.json()) as { prefs: BuiltinSpecialistPrefsDto };
  return body.prefs;
}

export async function updateBuiltinSpecialistPrefsRequest(
  slug: string,
  input: {
    readonly instructions?: string;
    readonly connectionIds?: readonly string[];
  },
): Promise<BuiltinSpecialistPrefsDto> {
  const response = await fetch(
    `${AGENT_URL}/api/builtin-specialists/${encodeURIComponent(slug)}/prefs`,
    {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify(input),
    },
  );
  handleAuth(response);
  if (!response.ok) {
    throw new Error(await readError(response));
  }
  const body = (await response.json()) as { prefs: BuiltinSpecialistPrefsDto };
  return body.prefs;
}
