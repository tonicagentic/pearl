// Include the file extension so this shared module also loads under Node ESM
// tests; Next publishes server.js with matching server.d.ts declarations.
import { after } from "next/server.js";

import {
  distinctIdFromHeaders,
  flushPostHogServer,
  getPostHogServer,
} from "@/lib/observability/posthog-server";

export type ProductEventName =
  | "user_signed_up"
  | "user_signed_in"
  | "user_signed_out"
  | "chat_created"
  | "chat_message_sent"
  | "chat_turn_settled"
  | "chat_turn_failed"
  | "connection_started"
  | "connection_completed"
  | "connection_failed"
  | "plaid_link_started"
  | "plaid_link_completed"
  | "billing_checkout_started"
  | "billing_usage_pack_checkout_started"
  | "billing_subscription_activated"
  | "automation_created"
  | "approval_granted"
  | "approval_denied"
  | "offline_sync_failed";

type ProductProperties = Readonly<Record<string, string | number | boolean | null>>;

const BLOCKED_KEYS = new Set([
  "email",
  "message",
  "text",
  "body",
  "content",
  "ssn",
  "account",
  "accountNumber",
  "token",
  "password",
]);

function sanitize(properties?: ProductProperties): Record<string, string | number | boolean | null> {
  if (!properties) return {};
  const next: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (BLOCKED_KEYS.has(key)) continue;
    next[key] = value;
  }
  return next;
}

export function captureProductEvent(input: {
  readonly event: ProductEventName;
  readonly distinctId: string;
  readonly properties?: ProductProperties;
  readonly headers?: Headers;
}): void {
  const posthog = getPostHogServer();
  if (!posthog) return;
  const fromHeaders = input.headers ? distinctIdFromHeaders(input.headers) : {};
  try {
    posthog.capture({
      distinctId: input.distinctId,
      event: input.event,
      properties: {
        ...sanitize(input.properties),
        ...(fromHeaders.sessionId ? { $session_id: fromHeaders.sessionId } : {}),
      },
    });
  } catch {
    return;
  }
  try {
    after(() => {
      void flushPostHogServer();
    });
  } catch {
    void flushPostHogServer();
  }
}
