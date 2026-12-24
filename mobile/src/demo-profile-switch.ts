import * as SecureStore from "expo-secure-store";

import { AGENT_URL, getAuthCookie } from "./eve-transport";

const DEMO_VIEWING_KEY = "pearl.demo-viewing.v1";

export type DemoProfileSummary = {
  readonly id: string;
  readonly displayName: string;
  readonly role: string;
  readonly primaryResidence: string;
  readonly tier: "hero" | "core";
};

export type DemoViewingState = {
  readonly profile: DemoProfileSummary;
  readonly returnToken: string;
  readonly expiresAt: string;
};

export type DemoSessionUser = {
  readonly id: string;
  readonly name: string | null;
  readonly email: string;
  readonly image: string | null;
};

function authHeaders(): Record<string, string> {
  const token = getAuthCookie();
  return token ? { authorization: `Bearer ${token}` } : {};
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      message?: string;
      error?: { message?: string } | string;
    };
    return (
      (typeof body.error === "string" ? body.error : body.error?.message) ??
      body.message ??
      "The request failed."
    );
  } catch {
    return "The request failed.";
  }
}

export async function listDemoProfiles(): Promise<
  readonly DemoProfileSummary[]
> {
  const response = await fetch(`${AGENT_URL}/api/auth/demo-profiles`, {
    headers: authHeaders(),
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  const body = (await response.json()) as {
    profiles?: readonly DemoProfileSummary[];
  };
  return body.profiles ?? [];
}

export async function requestDemoProfileSwitch(
  profileId: string,
): Promise<{
  readonly profile: DemoProfileSummary;
  readonly user: DemoSessionUser;
  readonly sessionToken: string;
  readonly returnToken: string;
  readonly expiresAt: string;
}> {
  const response = await fetch(`${AGENT_URL}/api/auth/demo-profiles/switch`, {
    method: "POST",
    headers: {
      ...authHeaders(),
      "content-type": "application/json",
    },
    body: JSON.stringify({ profileId }),
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  return (await response.json()) as {
    profile: DemoProfileSummary;
    user: DemoSessionUser;
    sessionToken: string;
    returnToken: string;
    expiresAt: string;
  };
}

export async function requestDemoProfileReturn(
  returnToken: string,
): Promise<{
  readonly sessionToken: string;
  readonly user: DemoSessionUser;
}> {
  const response = await fetch(`${AGENT_URL}/api/auth/demo-profiles/return`, {
    method: "POST",
    headers: {
      ...authHeaders(),
      "content-type": "application/json",
    },
    body: JSON.stringify({ returnToken }),
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  return (await response.json()) as {
    sessionToken: string;
    user: DemoSessionUser;
  };
}

export async function saveDemoViewingState(
  state: DemoViewingState,
): Promise<void> {
  await SecureStore.setItemAsync(DEMO_VIEWING_KEY, JSON.stringify(state));
}

export async function loadDemoViewingState(): Promise<DemoViewingState | null> {
  try {
    const raw = await SecureStore.getItemAsync(DEMO_VIEWING_KEY);
    if (!raw) return null;
    const state = JSON.parse(raw) as DemoViewingState;
    if (
      !state.returnToken ||
      !state.profile?.id ||
      new Date(state.expiresAt).getTime() <= Date.now()
    ) {
      await clearDemoViewingState();
      return null;
    }
    return state;
  } catch {
    await clearDemoViewingState();
    return null;
  }
}

export async function clearDemoViewingState(): Promise<void> {
  await SecureStore.deleteItemAsync(DEMO_VIEWING_KEY);
}
