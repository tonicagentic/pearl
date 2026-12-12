import type { ConnectionId } from "@/lib/connections/catalog";
import {
  BETTERSTACK_OAUTH_SCOPES,
  connectionTokenParams,
  DOCUSIGN_OAUTH_SCOPES,
  EXPO_OAUTH_SCOPES,
  FIGMA_OAUTH_SCOPES,
  GITHUB_OAUTH_SCOPES,
  GMAIL_OAUTH_SCOPES,
  GOOGLE_CLOUD_OAUTH_SCOPES,
  GOOGLE_CONTACTS_OAUTH_SCOPES,
  GOOGLE_DOCS_OAUTH_SCOPES,
  GOOGLE_SLIDES_OAUTH_SCOPES,
  NEON_OAUTH_SCOPES,
  OUTLOOK_OAUTH_SCOPES,
  SHEETS_OAUTH_SCOPES,
  SLACK_OAUTH_SCOPES,
} from "@/lib/connections/oauth-scopes";

/**
 * Scopes that providers never echo back on token introspection / headers.
 * GitHub's `X-OAuth-Scopes` header only lists GitHub OAuth scopes (`repo`,
 * `read:org`, `read:user`, `user:email`), never OIDC meta-scopes (`openid`,
 * `offline_access`), so checking those produces a permanent false-positive
 * "missing scopes" warning even right after re-authorizing.
 */
const NON_ECHOED_SCOPES: Partial<Record<ConnectionId, ReadonlySet<string>>> = {
  github: new Set(["openid", "offline_access"]),
};

/** Scopes Pearl asks for, including empty for providers that use connector defaults. */
export function requestedScopesFor(id: ConnectionId): readonly string[] {
  const fromParams = connectionTokenParams(id).scopes;
  if (fromParams) return fromParams;
  return [];
}

/**
 * Subset of `requestedScopesFor(id)` that can reliably be verified against the
 * provider's granted-scope header or introspection response.
 */
export function verifiableScopesFor(id: ConnectionId): readonly string[] {
  const requested = requestedScopesFor(id);
  const ignored = NON_ECHOED_SCOPES[id];
  if (!ignored) return requested;
  return requested.filter((scope) => !ignored.has(normalizeScope(scope)));
}

export function missingFromGranted(
  requested: readonly string[],
  granted: readonly string[] | undefined,
): readonly string[] | undefined {
  if (!granted || requested.length === 0) return undefined;
  const have = new Set(granted.map(normalizeScope));
  const missing = requested
    .map(normalizeScope)
    .filter((scope) => scope.length > 0 && !have.has(scope));
  return [...new Set(missing)];
}

function normalizeScope(scope: string): string {
  return scope.trim().toLowerCase();
}

/** Exported for tests — known requested-scope catalogs. */
export const GRANT_SCOPE_CATALOGS = {
  github: GITHUB_OAUTH_SCOPES,
  gmail: GMAIL_OAUTH_SCOPES,
  docs: GOOGLE_DOCS_OAUTH_SCOPES,
  slides: GOOGLE_SLIDES_OAUTH_SCOPES,
  sheets: SHEETS_OAUTH_SCOPES,
  "google-contacts": GOOGLE_CONTACTS_OAUTH_SCOPES,
  "google-cloud": GOOGLE_CLOUD_OAUTH_SCOPES,
  expo: EXPO_OAUTH_SCOPES,
  neon: NEON_OAUTH_SCOPES,
  betterstack: BETTERSTACK_OAUTH_SCOPES,
  slack: SLACK_OAUTH_SCOPES,
  outlook: OUTLOOK_OAUTH_SCOPES,
  figma: FIGMA_OAUTH_SCOPES,
  docusign: DOCUSIGN_OAUTH_SCOPES,
} as const;
