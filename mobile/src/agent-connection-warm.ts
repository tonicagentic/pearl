/**
 * Deduped ping to keep TLS/HTTP2 warm for AGENT_URL (quick path + REST).
 */

import { AppState, type AppStateStatus } from "react-native";

import { AGENT_URL, getAuthCookie } from "@/src/eve-transport";

const COOLDOWN_MS = 30_000;

let lastWarmAt = 0;
let inFlight: Promise<void> | null = null;
let appStateSub: { remove: () => void } | null = null;

type WarmHooks = {
  readonly onSuccess?: () => void;
  readonly onFailure?: () => void;
};

function authHeaders(): HeadersInit {
  const credential = getAuthCookie();
  return {
    "content-type": "application/json",
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

/** Fire-and-forget warm ping (send-limit POST). No-ops within cooldown. */
export function warmAgentConnection(hooks?: WarmHooks): void {
  const now = Date.now();
  if (inFlight) return;
  if (now - lastWarmAt < COOLDOWN_MS) return;

  inFlight = (async () => {
    try {
      const response = await fetch(`${AGENT_URL}/api/chats/send-limit`, {
        method: "POST",
        headers: authHeaders(),
        body: "{}",
      });
      lastWarmAt = Date.now();
      if (response.ok) hooks?.onSuccess?.();
      else if (response.status >= 500 || response.status === 0) {
        hooks?.onFailure?.();
      }
    } catch {
      hooks?.onFailure?.();
    } finally {
      inFlight = null;
    }
  })();
}

/** Warm on foreground; returns unsubscribe. */
export function startAgentConnectionWarmOnAppState(hooks?: WarmHooks): () => void {
  if (appStateSub) {
    appStateSub.remove();
    appStateSub = null;
  }
  const onChange = (state: AppStateStatus) => {
    if (state === "active") warmAgentConnection(hooks);
  };
  appStateSub = AppState.addEventListener("change", onChange);
  if (AppState.currentState === "active") {
    warmAgentConnection(hooks);
  }
  return () => {
    appStateSub?.remove();
    appStateSub = null;
  };
}
