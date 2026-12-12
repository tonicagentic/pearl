import { randomUUID } from "node:crypto";
import type { SessionAuthContext } from "eve/context";

/**
 * Per-process unforgeable nonce used exclusively by the trusted
 * `pearl-automation` channel routes when calling `invokeTool()` on behalf of
 * the Automations UI (where the user already confirmed Create/Edit/Delete in
 * the UI and `invokeTool` cannot pause for HITL).
 *
 * `byPrincipal` hashes only identity type, authenticator, issuer, and
 * principalId — never `attributes` — so adding this attribute keeps the exact
 * same eve schedule namespace as normal user turns.
 */
const TRUSTED_UI_TOKEN = randomUUID();
const TRUSTED_UI_ATTR = "__pearlAutomationUiToken";

type AuthLike = {
  readonly attributes?: Readonly<Record<string, string | readonly string[]>>;
} | null | undefined;

export function withTrustedAutomationUiAuth(
  auth: SessionAuthContext,
): SessionAuthContext {
  return {
    ...auth,
    attributes: {
      ...(auth.attributes ?? {}),
      [TRUSTED_UI_ATTR]: TRUSTED_UI_TOKEN,
    },
  };
}

export function isTrustedAutomationUiAuth(auth: AuthLike): boolean {
  return auth?.attributes?.[TRUSTED_UI_ATTR] === TRUSTED_UI_TOKEN;
}

export function automationApprovalDecision(session: {
  readonly auth?: { readonly current?: AuthLike };
} | null | undefined): "not-applicable" | "user-approval" {
  return isTrustedAutomationUiAuth(session?.auth?.current)
    ? "not-applicable"
    : "user-approval";
}
