import { PostHog } from "posthog-node";

import {
  posthogHost,
  posthogProjectToken,
  warnIfPostHogServerUnconfigured,
} from "@/lib/observability/posthog-config";

let client: PostHog | null | undefined;

export function getPostHogServer(): PostHog | null {
  if (client !== undefined) return client;
  if (!warnIfPostHogServerUnconfigured()) {
    client = null;
    return null;
  }
  const token = posthogProjectToken();
  if (!token) {
    client = null;
    return null;
  }
  client = new PostHog(token, {
    host: posthogHost(),
    flushAt: 1,
    flushInterval: 0,
    enableExceptionAutocapture: process.env.NEXT_RUNTIME === "nodejs",
  });
  return client;
}

export async function flushPostHogServer(): Promise<void> {
  const posthog = getPostHogServer();
  if (!posthog) return;
  try {
    await posthog.flush();
  } catch {
    // Analytics must never stall the request.
  }
}

export function distinctIdFromHeaders(headers: Headers): {
  readonly distinctId?: string;
  readonly sessionId?: string;
} {
  const distinctId = headers.get("x-posthog-distinct-id")?.trim() || undefined;
  const sessionId = headers.get("x-posthog-session-id")?.trim() || undefined;
  return { distinctId, sessionId };
}
