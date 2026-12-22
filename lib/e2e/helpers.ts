import { randomUUID, timingSafeEqual } from "node:crypto";
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

import { and, eq, sql } from "drizzle-orm";

import {
  getBillingAccount,
  upsertBillingAccount,
} from "@/lib/billing/accounts";
import {
  INCLUDED_USAGE_CENTS,
  getAppleIapSubscriptionId,
  getAppleUsagePackCredits,
  getTrialCapCents,
} from "@/lib/billing/config";
import { db } from "@/lib/db/client";
import { billingAccount, usageEvent, user } from "@/lib/db/schema";

function calendarMonthPeriod(): { start: Date; end: Date } {
  const now = new Date();
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
  );
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0),
  );
  return { start, end };
}

/**
 * Local-only Maestro helpers. Never available on Vercel production or when
 * NODE_ENV is production. Opt in with PEARL_E2E_HELPERS=1 on a local agent.
 */
export function e2eHelpersEnabled(): boolean {
  if (process.env.VERCEL_ENV === "production") return false;
  if (process.env.NODE_ENV === "production") return false;
  return process.env.PEARL_E2E_HELPERS === "1";
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function localHost(hostname: string): boolean {
  if (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname.endsWith(".localhost") ||
    hostname.startsWith("10.") ||
    hostname.startsWith("192.168.")
  ) {
    return true;
  }
  const private172 = /^172\.(\d{1,2})\./.exec(hostname);
  const octet = private172?.[1] ? Number(private172[1]) : -1;
  return octet >= 16 && octet <= 31;
}

function parseHost(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const value = raw.includes("://") ? raw : `http://${raw}`;
    return new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * E2E helpers are dangerous mutators by design. Require either an explicit
 * shared secret or a strictly local request context.
 */
export function e2eRequestAuthorized(request: Request): boolean {
  if (!e2eHelpersEnabled()) return false;

  const secret = process.env.PEARL_E2E_HELPER_SECRET?.trim();
  if (secret) {
    const provided = request.headers.get("x-pearl-e2e-secret")?.trim();
    return Boolean(provided && safeEqual(provided, secret));
  }

  const requestHost = parseHost(new URL(request.url).host);
  if (requestHost && localHost(requestHost)) return true;

  const originHost = parseHost(request.headers.get("origin"));
  if (originHost && localHost(originHost)) return true;

  const refererHost = parseHost(request.headers.get("referer"));
  if (refererHost && localHost(refererHost)) return true;

  return false;
}

/** Fixed-code email verification is on by default for local demo builds only. */
export function demoEmailVerificationEnabled(): boolean {
  if (process.env.VERCEL_ENV === "production") return false;
  if (process.env.NODE_ENV === "production") return false;
  return process.env.PEARL_DEMO_EMAIL_VERIFICATION !== "off";
}

export function demoEmailVerificationRequestAuthorized(
  request: Request,
): boolean {
  if (!demoEmailVerificationEnabled()) return false;
  const requestHost = parseHost(new URL(request.url).host);
  if (requestHost && localHost(requestHost)) return true;
  const originHost = parseHost(request.headers.get("origin"));
  return Boolean(originHost && localHost(originHost));
}

const CAPTURE_DIR = join(process.cwd(), "tmp");
const RESET_CAPTURE_PATH = join(CAPTURE_DIR, "e2e-last-reset-url.json");
const EMAIL_VERIFY_CAPTURE_PATH = join(
  CAPTURE_DIR,
  "e2e-last-email-verification.json",
);
export const DEFAULT_E2E_EMAIL_VERIFY_CODE = "424242";

export function captureE2eResetUrl(input: {
  readonly email: string;
  readonly url: string;
}): void {
  if (!e2eHelpersEnabled()) return;
  mkdirSync(CAPTURE_DIR, { recursive: true });
  writeFileSync(
    RESET_CAPTURE_PATH,
    JSON.stringify(
      {
        email: input.email.trim().toLowerCase(),
        url: input.url,
        capturedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
    "utf8",
  );
}

export function readE2eResetCapture(): {
  readonly email: string;
  readonly url: string;
  readonly token: string | null;
  readonly capturedAt: string;
} | null {
  if (!e2eHelpersEnabled()) return null;
  if (!existsSync(RESET_CAPTURE_PATH)) return null;
  try {
    const raw = JSON.parse(readFileSync(RESET_CAPTURE_PATH, "utf8")) as {
      email?: string;
      url?: string;
      capturedAt?: string;
    };
    if (!raw.email || !raw.url) return null;
    const token = extractResetToken(raw.url);
    return {
      email: raw.email,
      url: raw.url,
      token,
      capturedAt: raw.capturedAt ?? "",
    };
  } catch {
    return null;
  }
}

function extractResetToken(url: string): string | null {
  try {
    const parsed = new URL(url);
    const fromQuery = parsed.searchParams.get("token")?.trim();
    if (fromQuery) return fromQuery;
    // better-auth default: /api/auth/reset-password/<token>?callbackURL=…
    const pathMatch = /\/reset-password\/([^/?#]+)/.exec(parsed.pathname);
    if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]);
  } catch {
    // fall through
  }
  const queryMatch = /[?&]token=([^&]+)/.exec(url);
  if (queryMatch?.[1]) return decodeURIComponent(queryMatch[1]);
  const pathMatch = /\/reset-password\/([^/?#]+)/.exec(url);
  return pathMatch?.[1] ? decodeURIComponent(pathMatch[1]) : null;
}

export function captureE2eEmailVerification(input: {
  readonly email: string;
  readonly token: string;
}): void {
  if (!demoEmailVerificationEnabled()) return;
  mkdirSync(CAPTURE_DIR, { recursive: true });
  writeFileSync(
    EMAIL_VERIFY_CAPTURE_PATH,
    JSON.stringify(
      {
        email: input.email.trim().toLowerCase(),
        token: input.token,
        capturedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
    "utf8",
  );
}

export function readE2eEmailVerification(input: {
  readonly email: string;
  readonly code: string;
}): { readonly token: string; readonly capturedAt: string } | null {
  if (
    !demoEmailVerificationEnabled() ||
    !existsSync(EMAIL_VERIFY_CAPTURE_PATH)
  ) {
    return null;
  }
  const expected =
    process.env.PEARL_E2E_EMAIL_VERIFY_CODE?.trim() ||
    DEFAULT_E2E_EMAIL_VERIFY_CODE;
  if (!safeEqual(input.code.trim(), expected)) return null;
  try {
    const raw = JSON.parse(
      readFileSync(EMAIL_VERIFY_CAPTURE_PATH, "utf8"),
    ) as {
      email?: string;
      token?: string;
      capturedAt?: string;
    };
    if (
      raw.email?.trim().toLowerCase() !== input.email.trim().toLowerCase() ||
      !raw.token
    ) {
      return null;
    }
    return { token: raw.token, capturedAt: raw.capturedAt ?? "" };
  } catch {
    return null;
  }
}

/** Insert a usage event that exhausts the friend-trial soft cap. */
export async function exhaustFriendTrial(email: string): Promise<{
  readonly ok: true;
  readonly userId: string;
  readonly spentCents: number;
}> {
  if (!e2eHelpersEnabled()) {
    throw new Error("E2E helpers are disabled.");
  }
  const normalized = email.trim().toLowerCase();
  const [row] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, normalized))
    .limit(1);
  if (!row) {
    throw new Error(`No user for ${normalized}`);
  }

  const period = calendarMonthPeriod();
  const spentCents = getTrialCapCents();
  const idempotencyKey = `e2e-exhaust-${row.id}-${period.start.toISOString()}`;
  await db.delete(usageEvent).where(eq(usageEvent.idempotencyKey, idempotencyKey));
  await db.insert(usageEvent).values({
    id: randomUUID(),
    idempotencyKey,
    userId: row.id,
    periodStart: period.start,
    source: "e2e",
    costMicros: spentCents * 10_000,
    costCents: spentCents,
    billable: false,
    metadata: { e2e: true },
  });

  return { ok: true, userId: row.id, spentCents };
}

/** Clear prior e2e exhaustion rows for a clean re-run. */
export async function clearE2eExhaustion(email: string): Promise<void> {
  if (!e2eHelpersEnabled()) return;
  const normalized = email.trim().toLowerCase();
  const [row] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, normalized))
    .limit(1);
  if (!row) return;
  const period = calendarMonthPeriod();
  await db
    .delete(usageEvent)
    .where(
      and(
        eq(usageEvent.userId, row.id),
        eq(usageEvent.periodStart, period.start),
        eq(usageEvent.source, "e2e"),
      ),
    );
}

/**
 * Grant Apple subscription / usage pack without StoreKit (Maestro when Xcode
 * StoreKit Testing is not attached). Auth'd user only.
 */
export async function grantE2eAppleIap(input: {
  readonly userId: string;
  readonly productId: string;
}): Promise<{
  readonly kind: "subscription" | "consumable";
  readonly creditCents?: number;
  readonly prepaidCreditCents?: number;
  readonly status?: string;
}> {
  if (!e2eHelpersEnabled()) {
    throw new Error("E2E helpers are disabled.");
  }

  const subscriptionId = getAppleIapSubscriptionId();
  const packs = getAppleUsagePackCredits();
  const existing = await getBillingAccount(input.userId);

  if (input.productId === subscriptionId) {
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1);
    await upsertBillingAccount({
      userId: input.userId,
      stripeCustomerId: existing?.stripeCustomerId ?? null,
      stripeSubscriptionId: existing?.stripeSubscriptionId ?? null,
      status: "active",
      periodStart: now,
      periodEnd,
      metronomeCustomerId: existing?.metronomeCustomerId ?? null,
      usageCapCents: existing?.usageCapCents ?? INCLUDED_USAGE_CENTS,
      paymentProvider: "apple",
      appleOriginalTransactionId: `e2e-orig-${input.userId}`,
      appleProductId: subscriptionId,
      appleEnvironment: "Xcode",
      prepaidCreditCents: existing?.prepaidCreditCents,
    });
    return { kind: "subscription", status: "active" };
  }

  const creditCents = packs[input.productId];
  if (creditCents == null) {
    throw new Error(`Unknown Apple product: ${input.productId}`);
  }
  if (!existing || existing.paymentProvider !== "apple") {
    throw new Error("Subscribe with Apple before buying usage credits.");
  }
  if (!["active", "trialing"].includes(existing.status)) {
    throw new Error("Apple subscription is not active.");
  }

  const [updated] = await db
    .update(billingAccount)
    .set({
      prepaidCreditCents: sql`${billingAccount.prepaidCreditCents} + ${creditCents}`,
      updatedAt: new Date(),
    })
    .where(eq(billingAccount.userId, input.userId))
    .returning({ prepaidCreditCents: billingAccount.prepaidCreditCents });

  return {
    kind: "consumable",
    creditCents,
    prepaidCreditCents:
      updated?.prepaidCreditCents ?? existing.prepaidCreditCents + creditCents,
  };
}
