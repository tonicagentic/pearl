import { and, eq } from "drizzle-orm";

import {
  VAULT_PROVIDER_IDS,
  VAULT_PROVIDER_SPECS,
  type VaultCredentialStatus,
  type VaultProviderId,
} from "@/lib/connections/credential-providers";
import {
  credentialsKeyConfigured,
  decryptSecret,
  encryptSecret,
} from "@/lib/crypto/secrets";
import { db } from "@/lib/db/client";
import { userConnectorCredential } from "@/lib/db/schema";

export type CredentialFields = Record<string, string>;

export function normalizeShopDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
}

/**
 * Validate required fields and run a lightweight provider check before storing.
 * Returns a safe, non-secret `accountLabel` for the Settings UI.
 */
export async function validateAndLabelCredential(
  providerId: VaultProviderId,
  rawFields: CredentialFields,
): Promise<{
  readonly normalized: CredentialFields;
  readonly accountLabel: string;
}> {
  const spec = VAULT_PROVIDER_SPECS[providerId];
  const normalized: CredentialFields = {};

  for (const field of spec.fields) {
    const value = (rawFields[field.key] ?? "").trim();
    if (!value && !field.optional) {
      throw new Error(`${field.label} is required.`);
    }
    if (value) normalized[field.key] = value;
  }

  if (providerId === "shopify") {
    const domain = normalizeShopDomain(normalized.shopDomain ?? "");
    if (!domain.endsWith(".myshopify.com") && !domain.includes(".")) {
      throw new Error("Enter a valid Shopify store domain (e.g. store.myshopify.com).");
    }
    normalized.shopDomain = domain;
    const res = await fetch(`https://${domain}/admin/api/2025-01/shop.json`, {
      headers: { "X-Shopify-Access-Token": normalized.accessToken! },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Shopify rejected these credentials (${res.status}).`);
    }
    const data = (await res.json().catch(() => null)) as {
      shop?: { name?: string; domain?: string };
    } | null;
    return {
      normalized,
      accountLabel: data?.shop?.name?.trim() || domain,
    };
  }

  if (providerId === "typefully") {
    const res = await fetch("https://api.typefully.com/v1/drafts/recently-scheduled/", {
      headers: { "X-API-KEY": `Bearer ${normalized.apiKey!}` },
      cache: "no-store",
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error("Typefully rejected this API key.");
    }
    return { normalized, accountLabel: "Typefully API key" };
  }

  if (providerId === "luma") {
    const res = await fetch("https://public-api.lu.ma/public/v1/user/get-self", {
      headers: { "x-luma-api-key": normalized.apiKey! },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Luma rejected this API key (${res.status}).`);
    }
    const data = (await res.json().catch(() => null)) as {
      name?: string;
      email?: string;
    } | null;
    return {
      normalized,
      accountLabel: data?.email?.trim() || data?.name?.trim() || "Luma account",
    };
  }

  if (providerId === "ticketmaster") {
    const params = new URLSearchParams({
      apikey: normalized.apiKey!,
      size: "1",
    });
    const res = await fetch(
      `https://app.ticketmaster.com/discovery/v2/events.json?${params.toString()}`,
      { cache: "no-store" },
    );
    if (res.status === 401 || res.status === 403) {
      throw new Error("Ticketmaster rejected this Discovery API key.");
    }
    return { normalized, accountLabel: "Discovery API" };
  }

  if (providerId === "apple-developer") {
    const pem = normalized.privateKeyPem ?? "";
    if (!pem.includes("BEGIN PRIVATE KEY")) {
      throw new Error("Paste the full .p8 private key starting with -----BEGIN PRIVATE KEY-----.");
    }
    return {
      normalized,
      accountLabel: `Key ${normalized.keyId}`,
    };
  }

  if (providerId === "icloud-mail") {
    const email = (normalized.appleId ?? "").toLowerCase();
    if (!email.includes("@")) {
      throw new Error("Enter a valid Apple ID email address.");
    }
    normalized.appleId = email;
    return { normalized, accountLabel: email };
  }

  if (providerId === "expo-publish") {
    const res = await fetch("https://api.expo.dev/graphql", {
      method: "POST",
      headers: {
        authorization: `Bearer ${normalized.accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query: "query { me { username } }" }),
      cache: "no-store",
    });
    const data = await res.json().catch(() => null) as {
      data?: { me?: { username?: string } };
      errors?: readonly { message?: string }[];
    } | null;
    if (res.status === 401 || res.status === 403 || !data?.data?.me?.username) {
      throw new Error("Expo rejected this access token.");
    }
    return { normalized, accountLabel: data.data.me.username };
  }

  if (providerId === "apple-music") {
    const res = await fetch(
      "https://api.music.apple.com/v1/catalog/us/search?term=jazz&types=songs&limit=1",
      {
        headers: { Authorization: `Bearer ${normalized.developerToken!}` },
        cache: "no-store",
      },
    );
    if (res.status === 401 || res.status === 403) {
      throw new Error("Apple Music rejected this developer token.");
    }
    return {
      normalized,
      accountLabel: normalized.musicUserToken
        ? "Library & catalog"
        : "Catalog search",
    };
  }

  return { normalized, accountLabel: spec.label };
}

export async function listUserConnectorCredentials(
  userId: string,
): Promise<readonly VaultCredentialStatus[]> {
  if (!credentialsKeyConfigured()) {
    return VAULT_PROVIDER_IDS.map((providerId) => ({
      providerId,
      label: VAULT_PROVIDER_SPECS[providerId].label,
      status: "unavailable",
    }));
  }

  const rows = await db
    .select({
      providerId: userConnectorCredential.providerId,
      accountLabel: userConnectorCredential.accountLabel,
      status: userConnectorCredential.status,
      lastVerifiedAt: userConnectorCredential.lastVerifiedAt,
    })
    .from(userConnectorCredential)
    .where(eq(userConnectorCredential.userId, userId));

  const byProvider = new Map(rows.map((row) => [row.providerId, row]));

  return VAULT_PROVIDER_IDS.map((providerId) => {
    const row = byProvider.get(providerId);
    if (!row || row.status !== "connected") {
      return {
        providerId,
        label: VAULT_PROVIDER_SPECS[providerId].label,
        status: "not-connected",
      };
    }
    return {
      providerId,
      label: VAULT_PROVIDER_SPECS[providerId].label,
      status: "connected",
      accountLabel: row.accountLabel ?? undefined,
      lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
    };
  });
}

export async function saveUserConnectorCredential(
  userId: string,
  providerId: VaultProviderId,
  rawFields: CredentialFields,
): Promise<VaultCredentialStatus> {
  if (!credentialsKeyConfigured()) {
    throw new Error(
      "Encrypted credential storage is not configured on this server (USER_SECRETS_KEY).",
    );
  }
  const { normalized, accountLabel } = await validateAndLabelCredential(
    providerId,
    rawFields,
  );
  const encrypted = encryptSecret(JSON.stringify(normalized));
  const now = new Date();

  await db
    .insert(userConnectorCredential)
    .values({
      userId,
      providerId,
      accountLabel,
      credentialCiphertext: encrypted.ciphertext,
      credentialKeyId: encrypted.keyId,
      status: "connected",
      lastVerifiedAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        userConnectorCredential.userId,
        userConnectorCredential.providerId,
      ],
      set: {
        accountLabel,
        credentialCiphertext: encrypted.ciphertext,
        credentialKeyId: encrypted.keyId,
        status: "connected",
        lastVerifiedAt: now,
        updatedAt: now,
      },
    });

  return {
    providerId,
    label: VAULT_PROVIDER_SPECS[providerId].label,
    status: "connected",
    accountLabel,
    lastVerifiedAt: now.toISOString(),
  };
}

export async function deleteUserConnectorCredential(
  userId: string,
  providerId: VaultProviderId,
): Promise<void> {
  await db
    .delete(userConnectorCredential)
    .where(
      and(
        eq(userConnectorCredential.userId, userId),
        eq(userConnectorCredential.providerId, providerId),
      ),
    );
}

/**
 * Server-only: decrypt a user's stored credential payload for an agent tool.
 * Never return the decrypted fields to any HTTP response.
 */
export async function readUserConnectorSecret(
  userId: string,
  providerId: VaultProviderId,
): Promise<CredentialFields | null> {
  if (!credentialsKeyConfigured()) return null;
  const rows = await db
    .select({
      ciphertext: userConnectorCredential.credentialCiphertext,
      status: userConnectorCredential.status,
    })
    .from(userConnectorCredential)
    .where(
      and(
        eq(userConnectorCredential.userId, userId),
        eq(userConnectorCredential.providerId, providerId),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row || row.status !== "connected") return null;
  const parsed = JSON.parse(decryptSecret(row.ciphertext)) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  return parsed as CredentialFields;
}
