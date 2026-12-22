// Unified Google Workspace account client for mobile. One authorization grants
// Gmail, Calendar, Drive, Docs, Sheets, Slides, and Contacts access.

import { readResponseError } from "../../lib/connections/api-error";
import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";
import type { ConnectionId } from "./connections-client";

export const GOOGLE_WORKSPACE_CONNECTION_IDS = new Set<ConnectionId>([
  "gmail",
  "calendar",
  "drive",
  "docs",
  "sheets",
  "slides",
  "google-contacts",
]);

export type GoogleAccountStatus =
  | "connected"
  | "legacy"
  | "not-connected"
  | "unavailable"
  | "unknown";

export type GoogleAccountSummary = {
  readonly id: string;
  readonly emailLabel: string | null;
  readonly nickname: string | null;
  readonly status: GoogleAccountStatus;
  readonly detail: string;
  readonly legacyConnectionIds: readonly string[];
};

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return {
    "content-type": "application/json",
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

async function parseError(response: Response, fallback: string): Promise<never> {
  if (response.status === 401) sessionInvalid();
  throw new Error(await readResponseError(response, fallback));
}

export async function listGoogleAccounts(): Promise<GoogleAccountSummary[]> {
  const response = await fetch(`${AGENT_URL}/api/google-accounts`, {
    headers: authHeaders(),
    cache: "no-store",
  });
  if (!response.ok) {
    await parseError(response, "Could not load Google accounts");
  }
  const data = (await response.json()) as {
    accounts: GoogleAccountSummary[];
  };
  return data.accounts;
}

export async function updateGoogleAccountNickname(
  accountId: string,
  nickname: string | null,
): Promise<GoogleAccountSummary[]> {
  const response = await fetch(`${AGENT_URL}/api/google-accounts`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify({ accountId, nickname }),
  });
  if (!response.ok) {
    await parseError(response, "Could not update Google account");
  }
  const data = (await response.json()) as {
    accounts: GoogleAccountSummary[];
  };
  return data.accounts;
}

export async function authorizeGoogleAccount(
  accountId?: string,
  returnPath?: string,
): Promise<{ accountId: string; url: string; userCode?: string }> {
  const response = await fetch(`${AGENT_URL}/api/google-accounts/authorize`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      deviceCode: true,
      returnToApp: true,
      ...(accountId ? { accountId } : {}),
      ...(returnPath ? { returnPath } : {}),
    }),
  });
  if (!response.ok) {
    await parseError(response, "Could not start Google authorization");
  }
  return (await response.json()) as {
    accountId: string;
    url: string;
    userCode?: string;
  };
}

export async function revokeGoogleAccount(
  accountId: string,
): Promise<GoogleAccountSummary[]> {
  const response = await fetch(`${AGENT_URL}/api/google-accounts/revoke`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ accountId }),
  });
  if (!response.ok) {
    await parseError(response, "Could not disconnect Google account");
  }
  const data = (await response.json()) as {
    accounts: GoogleAccountSummary[];
  };
  return data.accounts;
}
