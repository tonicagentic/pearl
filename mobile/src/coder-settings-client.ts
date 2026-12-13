// Coder behavior settings for the signed-in account.

import {
  CODER_MODEL_MODES,
  CODER_PR_MODES,
  CODER_PUSH_APPROVALS,
  DEFAULT_CODER_SETTINGS,
  type CoderModelMode,
  type CoderPrMode,
  type CoderPushApproval,
  type CoderSettings,
  type CoderSettingsPatch,
} from "../../lib/coder/settings";
import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";

export {
  CODER_MODEL_MODES,
  CODER_PR_MODES,
  CODER_PUSH_APPROVALS,
  DEFAULT_CODER_SETTINGS,
};
export type {
  CoderModelMode,
  CoderPrMode,
  CoderPushApproval,
  CoderSettings,
  CoderSettingsPatch,
};

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return {
    "content-type": "application/json",
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

async function parseError(response: Response, fallback: string): Promise<never> {
  if (response.status === 401) {
    sessionInvalid();
  }
  let detail = fallback;
  try {
    const data = (await response.json()) as { error?: string };
    if (typeof data.error === "string" && data.error.trim()) {
      detail = data.error;
    }
  } catch {
    // keep fallback
  }
  throw new Error(detail);
}

export async function fetchCoderSettings(): Promise<CoderSettings> {
  const response = await fetch(`${AGENT_URL}/api/coder-settings`, {
    headers: authHeaders(),
    cache: "no-store",
  });
  if (!response.ok) {
    await parseError(response, "Could not load Coder settings");
  }
  return (await response.json()) as CoderSettings;
}

export async function updateCoderSettings(
  patch: CoderSettingsPatch,
): Promise<CoderSettings> {
  const response = await fetch(`${AGENT_URL}/api/coder-settings`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(patch),
  });
  if (!response.ok) {
    await parseError(response, "Could not save Coder settings");
  }
  return (await response.json()) as CoderSettings;
}
