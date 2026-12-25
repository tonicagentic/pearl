import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, like, lte } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { verification } from "@/lib/db/schema";

export type DesktopScheme = "pearl" | "pearl-dev";
const ticketPrefix = "desktop-handoff:";
const lifetimeMs = 60_000;

export function desktopScheme(value: unknown): DesktopScheme | null {
  return value === "pearl" || value === "pearl-dev" ? value : null;
}

export function isHandoffSecret(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function handoffSecret() {
  return randomBytes(32).toString("base64url");
}

export function handoffChallenge(verifier: string) {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

export function desktopCallback(scheme: DesktopScheme, result: { code: string } | { error: string }) {
  return `${scheme}://auth/callback?${new URLSearchParams(result)}`;
}

const ticketId = (code: string) => `${ticketPrefix}${handoffChallenge(code)}`;
const binding = (scheme: DesktopScheme, challenge: string) => `${ticketPrefix}${scheme}:${challenge}`;

export async function issueDesktopCode(scheme: DesktopScheme, challenge: string, browserSessionId: string) {
  const now = new Date();
  await db.delete(verification).where(and(
    like(verification.identifier, `${ticketPrefix}%`),
    lte(verification.expiresAt, now),
  ));
  const code = handoffSecret();
  await db.insert(verification).values({
    id: ticketId(code),
    identifier: binding(scheme, challenge),
    value: browserSessionId,
    expiresAt: new Date(now.getTime() + lifetimeMs),
  });
  return code;
}

export async function consumeDesktopCode(scheme: DesktopScheme, code: string, verifier: string) {
  const [ticket] = await db.delete(verification).where(and(
    eq(verification.id, ticketId(code)),
    eq(verification.identifier, binding(scheme, handoffChallenge(verifier))),
    gt(verification.expiresAt, new Date()),
  )).returning({ browserSessionId: verification.value });
  return ticket?.browserSessionId ?? null;
}
