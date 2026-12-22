import type {
  OnboardingPatch,
  OnboardingState,
} from "@/lib/onboarding/catalog";

import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { HttpError } from "./http";
import { sessionInvalid } from "./session-store";

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return {
    "content-type": "application/json",
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

async function parseError(response: Response, fallback: string): Promise<never> {
  if (response.status === 401) sessionInvalid();
  let detail = fallback;
  try {
    const data = (await response.json()) as { error?: string };
    if (typeof data.error === "string" && data.error.trim()) {
      detail = data.error;
    }
  } catch {
    // Keep the user-facing fallback.
  }
  throw new HttpError(detail, response.status, null);
}

export async function fetchOnboarding(): Promise<OnboardingState> {
  const response = await fetch(`${AGENT_URL}/api/onboarding`, {
    headers: authHeaders(),
    cache: "no-store",
  });
  if (!response.ok) {
    await parseError(response, "Could not load setup");
  }
  const data = (await response.json()) as { onboarding: OnboardingState };
  return data.onboarding;
}

export async function saveOnboarding(
  input: OnboardingPatch,
): Promise<OnboardingState> {
  const response = await fetch(`${AGENT_URL}/api/onboarding`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    await parseError(response, "Could not save setup");
  }
  const data = (await response.json()) as { onboarding: OnboardingState };
  return data.onboarding;
}
