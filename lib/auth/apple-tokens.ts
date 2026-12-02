import { and, eq } from "drizzle-orm";

import { generateAppleClientSecret } from "@/lib/auth/apple-client-secret";
import {
  credentialsKeyConfigured,
  decryptSecret,
  encryptSecret,
} from "@/lib/crypto/secrets";
import { db } from "@/lib/db/client";
import { account } from "@/lib/db/schema";

const APPLE_TOKEN_URL = "https://appleid.apple.com/auth/token";
const APPLE_REVOKE_URL = "https://appleid.apple.com/auth/revoke";

function appleTeamId(): string {
  return process.env.APPLE_TEAM_ID?.trim() ?? "";
}

function appleKeyId(): string {
  return process.env.APPLE_KEY_ID?.trim() ?? "";
}

function applePrivateKey(): string {
  return process.env.APPLE_PRIVATE_KEY?.trim() ?? "";
}

function appleBundleId(): string {
  return (
    process.env.APPLE_APP_BUNDLE_IDENTIFIER?.trim() || "com.tonicagentic.pearl"
  );
}

function appleServicesClientId(): string {
  return process.env.APPLE_CLIENT_ID?.trim() ?? "";
}

function appleSignInConfigured(): boolean {
  return Boolean(
    appleTeamId() && appleKeyId() && applePrivateKey() && appleServicesClientId(),
  );
}

async function clientSecretFor(clientId: string): Promise<string> {
  return generateAppleClientSecret({
    clientId,
    teamId: appleTeamId(),
    keyId: appleKeyId(),
    privateKey: applePrivateKey(),
  });
}

/**
 * Exchange a native Sign in with Apple authorization code for tokens.
 * Native codes are issued to the app bundle id, not the web services id.
 */
export async function exchangeAppleAuthorizationCode(
  authorizationCode: string,
): Promise<{ refreshToken: string | null }> {
  if (!appleSignInConfigured()) {
    throw new Error("Sign in with Apple is not configured.");
  }
  const clientId = appleBundleId();
  const clientSecret = await clientSecretFor(clientId);
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code: authorizationCode,
    grant_type: "authorization_code",
  });
  const response = await fetch(APPLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const payload = (await response.json().catch(() => null)) as {
    refresh_token?: unknown;
    error?: unknown;
  } | null;
  if (!response.ok) {
    const detail =
      typeof payload?.error === "string" ? payload.error : response.statusText;
    throw new Error(`Apple token exchange failed (${detail}).`);
  }
  const refreshToken =
    typeof payload?.refresh_token === "string" && payload.refresh_token.trim()
      ? payload.refresh_token.trim()
      : null;
  return { refreshToken };
}

async function revokeAppleToken(params: {
  readonly clientId: string;
  readonly token: string;
  readonly tokenTypeHint: "refresh_token" | "access_token";
}): Promise<void> {
  const clientSecret = await clientSecretFor(params.clientId);
  const body = new URLSearchParams({
    client_id: params.clientId,
    client_secret: clientSecret,
    token: params.token,
    token_type_hint: params.tokenTypeHint,
  });
  const response = await fetch(APPLE_REVOKE_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  // Apple returns 200 on success. Treat other statuses as soft failures.
  if (!response.ok && response.status !== 200) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Apple revoke failed (${response.status})${text ? `: ${text.slice(0, 120)}` : ""}`,
    );
  }
}

async function findAppleAccountId(userId: string): Promise<string | null> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const rows = await db
      .select({ id: account.id })
      .from(account)
      .where(
        and(eq(account.userId, userId), eq(account.providerId, "apple")),
      )
      .limit(1);
    if (rows[0]) return rows[0].id;
    await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
  }
  return null;
}

/**
 * Exchange the native authorization code and store the encrypted refresh
 * token on the user's Apple account row for later revoke-on-delete.
 */
export async function storeAppleNativeRefreshToken(params: {
  readonly userId: string;
  readonly authorizationCode: string;
}): Promise<void> {
  if (!credentialsKeyConfigured()) {
    console.warn(
      "[apple-tokens] USER_SECRETS_KEY missing; skipping Apple refresh token store.",
    );
    return;
  }
  // Wait for the better-auth Apple account row before consuming the code.
  const accountId = await findAppleAccountId(params.userId);
  if (!accountId) {
    console.warn(
      "[apple-tokens] No Apple account row yet; skipping refresh token store.",
    );
    return;
  }
  const { refreshToken } = await exchangeAppleAuthorizationCode(
    params.authorizationCode,
  );
  if (!refreshToken) {
    // Apple may omit refresh_token on re-auth; nothing to store.
    return;
  }
  const encrypted = encryptSecret(refreshToken);
  await db
    .update(account)
    .set({
      appleNativeRefreshTokenCiphertext: encrypted.ciphertext,
      appleNativeRefreshTokenKeyId: encrypted.keyId,
      updatedAt: new Date(),
    })
    .where(eq(account.id, accountId));
}

/**
 * Best-effort Sign in with Apple token revoke before account deletion.
 * Missing tokens or Apple outages must not block deletion.
 */
export async function revokeAppleTokensForUser(userId: string): Promise<void> {
  if (!appleSignInConfigured()) {
    return;
  }
  const rows = await db
    .select({
      appleNativeRefreshTokenCiphertext:
        account.appleNativeRefreshTokenCiphertext,
      refreshToken: account.refreshToken,
    })
    .from(account)
    .where(
      and(eq(account.userId, userId), eq(account.providerId, "apple")),
    );

  for (const row of rows) {
    if (
      row.appleNativeRefreshTokenCiphertext &&
      credentialsKeyConfigured()
    ) {
      try {
        const token = decryptSecret(row.appleNativeRefreshTokenCiphertext);
        await revokeAppleToken({
          clientId: appleBundleId(),
          token,
          tokenTypeHint: "refresh_token",
        });
      } catch (error) {
        console.warn("[apple-tokens] native revoke failed", error);
      }
    }

    // Web OAuth refresh tokens (when not encrypted / still readable).
    const webToken = row.refreshToken?.trim();
    if (webToken && appleServicesClientId()) {
      try {
        await revokeAppleToken({
          clientId: appleServicesClientId(),
          token: webToken,
          tokenTypeHint: "refresh_token",
        });
      } catch (error) {
        console.warn("[apple-tokens] web revoke failed", error);
      }
    }
  }
}
