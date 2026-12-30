/**
 * Hosted production billing. On when the app runs in database (production)
 * mode and PEARL_BILLING is not explicitly "off". Self-hosters who want
 * production persistence without Pearl invoices set PEARL_BILLING=off.
 *
 * Free tier: every signed-in, non-paying account gets a soft spend cap
 * (default $5/month of operator AI cost). PEARL_TRIAL_ALLOWLIST remains for
 * docs / review accounts and does not confer unlimited usage.
 * Anonymous guests get a short free message allowance before sign-up.
 *
 * Paying: $29.99/mo. Apple-only (no Stripe/Metronome) hard-stops at
 * INCLUDED_USAGE_CENTS (+ prepaid packs). Stripe Checkout or Apple extended
 * usage unlocks an adjustable spend cap defaulting to DEFAULT_USAGE_CAP_CENTS.
 */

/** Spend cap when Stripe overage billing is on (Metronome → card). */
export const DEFAULT_USAGE_CAP_CENTS = 10_000;
/** Monthly operator-cost allowance for non-paying accounts. */
export const DEFAULT_FREE_CAP_CENTS = 500;
/** @deprecated Compatibility alias for older clients and tests. */
export const DEFAULT_TRIAL_CAP_CENTS = DEFAULT_FREE_CAP_CENTS;
/** Apple-only included usage before packs or extended Stripe billing. */
export const INCLUDED_USAGE_CENTS = 1000;
/** Hosted subscription list price (Stripe + App Store). */
export const SUBSCRIPTION_PRICE_CENTS = 2999;
/** Guest (anonymous) users may send this many turns before signup. */
export const GUEST_MESSAGE_LIMIT = 3;

/** Rough reservation for a model turn before real usage lands. */
export const DEFAULT_TURN_RESERVATION_CENTS = 50;

/**
 * Whether the next turn cannot start. Matches `reserve_pearl_spend`: the hold
 * is refused when spent + reserved + hold would exceed the cap. An in-flight
 * turn already has its hold, so only an actual overage stops it.
 */
export function spendBlocksNextTurn(input: {
  readonly spentCents: number;
  readonly reservedCents: number;
  readonly capCents: number;
  readonly inTurn?: boolean;
}): boolean {
  const committed = input.spentCents + input.reservedCents;
  if (committed >= input.capCents) return true;
  if (input.inTurn) return false;
  return committed + DEFAULT_TURN_RESERVATION_CENTS > input.capCents;
}

/** Rough reservation for an Exa agent run. */
export const DEFAULT_EXA_RESERVATION_CENTS = 100;

/**
 * Fallback whole-cent mirror for web_search reservations / legacy UI.
 * Exact ledger writes use `exaSearchMicros` ($0.007 Exa auto).
 */
export const WEB_SEARCH_FALLBACK_CENTS = 1;

/**
 * Fallback cents per generated image when the model is unknown and Gateway
 * reports no cost. Matches default `spacexai/grok-imagine-image-2.0` ($0.06).
 */
export const IMAGE_FALLBACK_CENTS = 6;

/**
 * Vercel Sandbox pricing: active CPU time. Defaults match published rates
 * ($0.03028 / vCPU-hour ≈ 0.000840 / vCPU-minute). Override with env.
 */
export function sandboxCentsPerVcpuMinute(): number {
  const raw = process.env.PEARL_SANDBOX_CENTS_PER_VCPU_MINUTE?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  // 0.03028 USD per vCPU-hour → 0.00050467 USD per vCPU-minute → ~0.05 cents
  return 0.050467;
}

export function isBillingExplicitlyOff(): boolean {
  return process.env.PEARL_BILLING?.trim().toLowerCase() === "off";
}

function hasEnv(name: string): boolean {
  return Boolean(process.env[name]?.trim());
}

/** Stripe keys required to create Checkout and verify webhooks. */
export function isStripeConfigured(): boolean {
  return (
    hasEnv("STRIPE_SECRET_KEY") &&
    hasEnv("STRIPE_PRICE_ID") &&
    hasEnv("STRIPE_WEBHOOK_SECRET")
  );
}

/** Metronome token required to invoice usage onto the Stripe customer. */
export function isMetronomeConfigured(): boolean {
  return hasEnv("METRONOME_API_TOKEN");
}

/** Default App Store product id for the $29.99/month subscription. */
export const DEFAULT_APPLE_IAP_SUBSCRIPTION_ID = "pearl_monthly";

/** Default consumable usage credit packs (product id → credit cents). */
export const DEFAULT_APPLE_USAGE_PACKS: Readonly<Record<string, number>> = {
  pearl_usage_10: 1000,
  pearl_usage_25: 2500,
  pearl_usage_50: 5000,
};

/** Stripe Checkout lookup keys and prepaid credits for the same three packs. */
export const STRIPE_USAGE_PACKS = [
  {
    lookupKey: "pearl_usage_10",
    envName: "STRIPE_USAGE_PRICE_10_ID",
    creditCents: 1000,
    unitAmount: 1000,
    name: "Pearl usage $10",
  },
  {
    lookupKey: "pearl_usage_25",
    envName: "STRIPE_USAGE_PRICE_25_ID",
    creditCents: 2500,
    unitAmount: 2500,
    name: "Pearl usage $25",
  },
  {
    lookupKey: "pearl_usage_50",
    envName: "STRIPE_USAGE_PRICE_50_ID",
    creditCents: 5000,
    unitAmount: 5000,
    name: "Pearl usage $50",
  },
] as const;

export type StripeUsagePackLookupKey =
  (typeof STRIPE_USAGE_PACKS)[number]["lookupKey"];

/** Auto-renewable subscription product id (App Store Connect). */
export function getAppleIapSubscriptionId(): string {
  return (
    process.env.APPLE_IAP_SUBSCRIPTION_ID?.trim() ||
    DEFAULT_APPLE_IAP_SUBSCRIPTION_ID
  );
}

/**
 * Consumable usage packs. Override with comma-separated `id:cents` pairs, e.g.
 * `pearl_usage_10:1000,pearl_usage_25:2500`.
 */
export function getAppleUsagePackCredits(): Readonly<Record<string, number>> {
  const raw = process.env.APPLE_IAP_USAGE_PRODUCT_IDS?.trim();
  if (!raw) {
    return DEFAULT_APPLE_USAGE_PACKS;
  }
  const packs: Record<string, number> = {};
  for (const entry of raw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const [idPart, centsPart] = trimmed.includes(":")
      ? trimmed.split(":", 2)
      : [trimmed, undefined];
    const id = idPart?.trim();
    if (!id) continue;
    const fromDefault = DEFAULT_APPLE_USAGE_PACKS[id];
    const cents = centsPart ? Number(centsPart) : fromDefault;
    if (Number.isFinite(cents) && (cents as number) > 0) {
      packs[id] = Math.floor(cents as number);
    } else if (fromDefault) {
      packs[id] = fromDefault;
    }
  }
  return Object.keys(packs).length > 0 ? packs : DEFAULT_APPLE_USAGE_PACKS;
}

export function getAppleIapBundleId(): string {
  return (
    process.env.APPLE_APP_BUNDLE_IDENTIFIER?.trim() ||
    process.env.APPLE_IAP_BUNDLE_ID?.trim() ||
    "com.tonicagentic.pearl"
  );
}

/** Numeric App Store app id (required to verify Production JWS). */
export function getAppleAppAppleId(): number | null {
  const raw =
    process.env.APPLE_APP_APPLE_ID?.trim() ||
    process.env.APPLE_IAP_APP_APPLE_ID?.trim();
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isAppleIapConfigured(): boolean {
  return (
    hasEnv("APPLE_IAP_ISSUER_ID") &&
    hasEnv("APPLE_IAP_KEY_ID") &&
    Boolean(process.env.APPLE_IAP_PRIVATE_KEY?.trim())
  );
}

function sandboxTesters(): string[] {
  // Static `process.env.NAME` is required so Next includes the var in the
  // server bundle. Keep it a Config (not Secret) so production builds see it.
  return (process.env.APPLE_IAP_SANDBOX_USER_IDS ?? "")
    .split(",")
    .map((id: string) => id.trim())
    .filter(Boolean);
}

function unrestrictedSandbox(): boolean {
  if (process.env.VERCEL_ENV === "production") return false;
  return process.env.NODE_ENV !== "production" ||
    process.env.APPLE_IAP_ALLOW_SANDBOX?.trim() === "1";
}

/** Server notifications must be verified before we can look up their owner. */
export function canVerifyAppleSandbox(): boolean {
  return unrestrictedSandbox() || sandboxTesters().length > 0;
}

export function canUseAppleSandbox(userId: string): boolean {
  return unrestrictedSandbox() || sandboxTesters().includes(userId);
}

/**
 * Paying users need Stripe. Metronome is required to invoice usage onto the
 * Stripe customer; without it Checkout can still collect the subscription but
 * usage ingest is skipped until the token is present.
 */
export function isBillingProvidersConfigured(): boolean {
  return isStripeConfigured();
}

export function getStripePriceId(): string {
  return process.env.STRIPE_PRICE_ID!.trim();
}

export function getStripeUsagePack(
  lookupKey: string,
): (typeof STRIPE_USAGE_PACKS)[number] | null {
  return STRIPE_USAGE_PACKS.find((pack) => pack.lookupKey === lookupKey) ?? null;
}

export function getStripeUsagePriceId(lookupKey: string): string | null {
  const pack = getStripeUsagePack(lookupKey);
  if (!pack) return null;
  const value = process.env[pack.envName]?.trim();
  return value || null;
}

export function isStripeUsagePacksConfigured(): boolean {
  return STRIPE_USAGE_PACKS.every((pack) => Boolean(process.env[pack.envName]?.trim()));
}

export function stripeUsagePackCreditsByPriceId(): Readonly<Record<string, number>> {
  const credits: Record<string, number> = {};
  for (const pack of STRIPE_USAGE_PACKS) {
    const priceId = process.env[pack.envName]?.trim();
    if (priceId) credits[priceId] = pack.creditCents;
  }
  return credits;
}

export function getStripeWebhookSecret(): string {
  return process.env.STRIPE_WEBHOOK_SECRET!.trim();
}

export function getMetronomeApiToken(): string | null {
  const token = process.env.METRONOME_API_TOKEN?.trim();
  return token || null;
}

export function getMetronomeRateCardId(): string | null {
  return process.env.METRONOME_RATE_CARD_ID?.trim() || null;
}

export type BillingBlockReason =
  | "unpaid"
  | "payment_failed"
  | "cap_reached"
  | "trial_cap_reached"
  | "guest_limit_reached"
  | "billing_misconfigured";

/** Comma-separated allowlist of emails for the friend-beta trial. */
export function getTrialAllowlist(): readonly string[] {
  const raw = process.env.PEARL_TRIAL_ALLOWLIST?.trim();
  if (!raw) {
    return [];
  }
  return raw
    .split(",")
    .map((entry: string) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isEmailOnTrialAllowlist(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  return getTrialAllowlist().includes(normalized);
}

/** Operator-cost cap for free users. Default $5. */
export function getTrialCapCents(): number {
  const raw =
    process.env.PEARL_FREE_CAP_CENTS?.trim() ||
    process.env.PEARL_TRIAL_CAP_CENTS?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.floor(parsed);
    }
  }
  return DEFAULT_FREE_CAP_CENTS;
}

/** Whole dollars when the amount is even; otherwise two decimal places. */
function formatCapUsd(cents: number): string {
  const rounded = Math.max(0, Math.round(cents));
  const dollars = Math.floor(rounded / 100);
  const remainder = rounded % 100;
  if (remainder === 0) return `$${dollars}`;
  return `$${dollars}.${String(remainder).padStart(2, "0")}`;
}

export function blockMessage(reason: BillingBlockReason): string {
  switch (reason) {
    case "unpaid":
      return "Subscribe to Pearl to keep chatting. $29.99/month includes $10 of usage.";
    case "payment_failed":
      return "Your last payment failed. Update your card to keep chatting.";
    case "cap_reached":
      return "You reached your usage spend cap for this period. Open Billing to add a credit pack or raise your cap, or wait until the period resets.";
    case "trial_cap_reached":
      return `You used this month’s ${formatCapUsd(getTrialCapCents())} fair-use allowance. Subscribe to Pearl for higher limits and the full model catalog, or wait until next month.`;
    case "guest_limit_reached":
      return "Sign up to continue chatting. Your conversation will stay with your account.";
    case "billing_misconfigured":
      return "Billing is not configured on this deployment. Try again later.";
  }
}
