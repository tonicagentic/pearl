import { and, asc, eq } from "drizzle-orm";

import { decryptSecret, encryptSecret } from "@/lib/crypto/secrets";
import { db } from "@/lib/db/client";
import {
  browserSiteSession,
  type BrowserSiteSession,
} from "@/lib/db/schema";

export type SavedSiteSummary = {
  readonly id: string;
  readonly domain: string;
  readonly label: string;
  readonly lastUsedAt: string;
  readonly expiresAt: string | null;
};

/** Normalize host → eTLD+1-ish registrable domain (simple last-two-labels). */
export function normalizeSiteDomain(input: string): string {
  let host = input.trim().toLowerCase();
  host = host.replace(/^https?:\/\//, "");
  host = host.split("/")[0] ?? host;
  host = host.split(":")[0] ?? host;
  host = host.replace(/^www\./, "");
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  // Keep last two labels for common cases (amazon.com); keep three for
  // co.uk-style when the penultimate is a short public suffix.
  const penultimate = parts[parts.length - 2] ?? "";
  if (penultimate.length <= 3 && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return parts.slice(-2).join(".");
}

export function toSavedSiteSummary(
  row: BrowserSiteSession,
): SavedSiteSummary {
  return {
    id: row.id,
    domain: row.domain,
    label: row.label,
    lastUsedAt: row.lastUsedAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
  };
}

export async function listSavedSiteSessions(
  userId: string,
): Promise<readonly SavedSiteSummary[]> {
  const rows = await db
    .select()
    .from(browserSiteSession)
    .where(eq(browserSiteSession.userId, userId))
    .orderBy(asc(browserSiteSession.domain));
  return rows.map(toSavedSiteSummary);
}

export async function getSiteSessionByDomain(
  userId: string,
  domain: string,
): Promise<BrowserSiteSession | null> {
  const normalized = normalizeSiteDomain(domain);
  const [row] = await db
    .select()
    .from(browserSiteSession)
    .where(
      and(
        eq(browserSiteSession.userId, userId),
        eq(browserSiteSession.domain, normalized),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function decryptSiteStorageState(
  row: BrowserSiteSession,
): Promise<unknown> {
  const plaintext = decryptSecret(row.storageStateCiphertext);
  return JSON.parse(plaintext) as unknown;
}

export async function saveSiteSession(input: {
  readonly userId: string;
  readonly domain: string;
  readonly label?: string;
  readonly storageState: unknown;
  readonly expiresAt?: Date | null;
}): Promise<SavedSiteSummary> {
  const domain = normalizeSiteDomain(input.domain);
  if (!domain || !domain.includes(".")) {
    throw new Error("Domain must look like example.com.");
  }
  const { ciphertext } = encryptSecret(JSON.stringify(input.storageState));
  const label = input.label?.trim() || domain;
  const now = new Date();

  const existing = await getSiteSessionByDomain(input.userId, domain);
  if (existing) {
    const [updated] = await db
      .update(browserSiteSession)
      .set({
        label,
        storageStateCiphertext: ciphertext,
        lastUsedAt: now,
        expiresAt: input.expiresAt ?? existing.expiresAt,
        updatedAt: now,
      })
      .where(eq(browserSiteSession.id, existing.id))
      .returning();
    return toSavedSiteSummary(updated!);
  }

  const [created] = await db
    .insert(browserSiteSession)
    .values({
      userId: input.userId,
      domain,
      label,
      storageStateCiphertext: ciphertext,
      lastUsedAt: now,
      expiresAt: input.expiresAt ?? null,
    })
    .returning();
  return toSavedSiteSummary(created!);
}

export async function touchSiteSession(
  userId: string,
  domain: string,
): Promise<void> {
  const row = await getSiteSessionByDomain(userId, domain);
  if (!row) return;
  await db
    .update(browserSiteSession)
    .set({ lastUsedAt: new Date(), updatedAt: new Date() })
    .where(eq(browserSiteSession.id, row.id));
}

export async function deleteSiteSession(
  userId: string,
  id: string,
): Promise<boolean> {
  const [row] = await db
    .select()
    .from(browserSiteSession)
    .where(
      and(
        eq(browserSiteSession.userId, userId),
        eq(browserSiteSession.id, id),
      ),
    )
    .limit(1);
  if (!row) return false;
  await db
    .delete(browserSiteSession)
    .where(eq(browserSiteSession.id, id));
  return true;
}
