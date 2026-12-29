import { defineHook } from "eve/hooks";

import { rejectHostedTool } from "@/agent/lib/hosted-turn-finish";
import { checkEgress } from "@/lib/privacy/redact";

/**
 * Refuse third-party egress when the tool/agent input carries private context
 * (health, financial, credentials, identifiers). Covers search/fetch/exa/browser
 * and the inputs leaving the conversation for Code or delegated work.
 */
export const EGRESS_CAPABILITIES = new Set([
  "web_search",
  "web_fetch",
  "exa_agent_run",
  "browser",
  "coder",
  "repo_create",
  "repo_edit",
  "repo_shell",
  "repo_draft_pr",
  "run_with_env",
  "researcher",
  "designer",
  "list-builder",
  "updates",
  "search_x",
]);

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Reason to refuse this hosted call, or null when the payload may leave. */
export function privacyEgressRefusal(
  capabilityName: string | undefined,
  input: unknown,
): string | null {
  if (!capabilityName || !EGRESS_CAPABILITIES.has(capabilityName)) {
    return null;
  }
  const result = checkEgress(JSON.stringify(input ?? ""));
  return result.ok ? null : result.reason;
}

export default defineHook({
  events: {
    async "call.requested"(event, ctx) {
      try {
        const data = event.data as {
          readonly callId?: unknown;
          readonly capability?: { readonly kind?: string; readonly name?: string };
          readonly input?: unknown;
        };
        const reason = privacyEgressRefusal(data.capability?.name, data.input);
        if (!reason) {
          return;
        }

        // Decline this tool so the turn can still reply. Cancel only when the
        // hosted finish path cannot reject the call (non-interactive turns).
        const callId = asString(data.callId) ?? asString(event.data.callId);
        if (callId && rejectHostedTool(callId, reason)) {
          return;
        }
        ctx.cancel(reason);
      } catch (error) {
        console.error("[privacy-egress] call.requested", error);
      }
    },
  },
});
