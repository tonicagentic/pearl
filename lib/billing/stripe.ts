import Stripe from "stripe";

import {
  getStripePriceId,
  getStripeUsagePack,
  getStripeUsagePriceId,
  isStripeConfigured,
} from "@/lib/billing/config";
import { getEffectiveAppUrl } from "@/lib/auth-url";

let client: Stripe | null | undefined;

export function getStripe(): Stripe | null {
  if (client !== undefined) {
    return client;
  }

  if (!isStripeConfigured()) {
    client = null;
    return client;
  }

  const key = process.env.STRIPE_SECRET_KEY!.trim();
  client = new Stripe(key, {
    apiVersion: "2026-10-28.endive",
    typescript: true,
  });
  return client;
}

function randomSuffix(length = 8): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz";
  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)]!;
  }
  return out;
}

/**
 * Create a Checkout Session for the $29.99/month subscription. The caller must
 * already be a signed-in, non-exempt user. Access unlocks only from webhooks.
 */
export async function createSubscriptionCheckoutSession(input: {
  readonly userId: string;
  readonly email: string;
  readonly stripeCustomerId?: string | null;
  readonly successPath?: string;
  readonly cancelPath?: string;
}): Promise<{ readonly url: string; readonly sessionId: string }> {
  const stripe = getStripe();
  if (!stripe) {
    throw new Error("Stripe is not configured.");
  }

  const origin = getEffectiveAppUrl().replace(/\/$/, "");
  const successPath = input.successPath ?? "/billing/success";
  const cancelPath = input.cancelPath ?? "/billing";

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: input.stripeCustomerId ?? undefined,
    customer_email: input.stripeCustomerId ? undefined : input.email,
    client_reference_id: input.userId,
    line_items: [{ price: getStripePriceId(), quantity: 1 }],
    success_url: `${origin}${successPath}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}${cancelPath}`,
    metadata: { userId: input.userId },
    subscription_data: {
      metadata: { userId: input.userId },
    },
    allow_promotion_codes: true,
    payment_method_collection: "if_required",
    // Dynamic payment methods — do not pass payment_method_types.
    integration_identifier: `pearl_sub_${randomSuffix()}`,
  });

  if (!session.url) {
    throw new Error("Stripe Checkout Session has no URL.");
  }

  return { url: session.url, sessionId: session.id };
}

/**
 * One-time Checkout for a prepaid usage pack. Does not create a subscription.
 * Apple stays the base paymentProvider when an Apple subscriber buys a pack.
 */
export async function createUsagePackCheckoutSession(input: {
  readonly userId: string;
  readonly email: string;
  readonly lookupKey: string;
  readonly stripeCustomerId?: string | null;
  readonly successPath?: string;
  readonly cancelPath?: string;
}): Promise<{
  readonly url: string;
  readonly sessionId: string;
  readonly stripeCustomerId: string;
}> {
  const stripe = getStripe();
  if (!stripe) {
    throw new Error("Stripe is not configured.");
  }

  const pack = getStripeUsagePack(input.lookupKey);
  const priceId = getStripeUsagePriceId(input.lookupKey);
  if (!pack || !priceId) {
    throw new Error("Usage packs are not configured.");
  }

  const origin = getEffectiveAppUrl().replace(/\/$/, "");
  const successPath = input.successPath ?? "/billing/success";
  const cancelPath = input.cancelPath ?? "/billing";

  let customerId = input.stripeCustomerId ?? null;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: input.email,
      metadata: { userId: input.userId },
    });
    customerId = customer.id;
  }

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: customerId,
    client_reference_id: input.userId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${origin}${successPath}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}${cancelPath}`,
    metadata: {
      userId: input.userId,
      purpose: "usage_pack",
      lookupKey: pack.lookupKey,
      creditCents: String(pack.creditCents),
    },
    allow_promotion_codes: true,
    payment_intent_data: {
      metadata: {
        userId: input.userId,
        purpose: "usage_pack",
        lookupKey: pack.lookupKey,
      },
    },
    integration_identifier: `pearl_pack_${randomSuffix()}`,
  });

  if (!session.url) {
    throw new Error("Stripe Checkout Session has no URL.");
  }

  return { url: session.url, sessionId: session.id, stripeCustomerId: customerId };
}

/**
 * Collect a card for Apple subscribers who want Metronome pay-as-you-go usage.
 * Does not create a Stripe subscription — the base plan stays on StoreKit.
 */
export async function createExtendedUsageSetupSession(input: {
  readonly userId: string;
  readonly email: string;
  readonly stripeCustomerId?: string | null;
  readonly successPath?: string;
  readonly cancelPath?: string;
}): Promise<{
  readonly url: string;
  readonly sessionId: string;
  readonly stripeCustomerId: string;
}> {
  const stripe = getStripe();
  if (!stripe) {
    throw new Error("Stripe is not configured.");
  }

  const origin = getEffectiveAppUrl().replace(/\/$/, "");
  const successPath = input.successPath ?? "/billing/success";
  const cancelPath = input.cancelPath ?? "/billing";

  let customerId = input.stripeCustomerId ?? null;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: input.email,
      metadata: { userId: input.userId },
    });
    customerId = customer.id;
  }

  const session = await stripe.checkout.sessions.create({
    mode: "setup",
    customer: customerId,
    client_reference_id: input.userId,
    success_url: `${origin}${successPath}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}${cancelPath}`,
    metadata: { userId: input.userId, purpose: "extended_usage" },
    currency: "usd",
    integration_identifier: `pearl_usage_${randomSuffix()}`,
  });

  if (!session.url) {
    throw new Error("Stripe Checkout Session has no URL.");
  }

  return {
    url: session.url,
    sessionId: session.id,
    stripeCustomerId: customerId,
  };
}

export async function createCustomerPortalSession(input: {
  readonly stripeCustomerId: string;
  readonly returnPath?: string;
}): Promise<{ readonly url: string }> {
  const stripe = getStripe();
  if (!stripe) {
    throw new Error("Stripe is not configured.");
  }

  const origin = getEffectiveAppUrl().replace(/\/$/, "");
  const returnPath = input.returnPath ?? "/settings/usage";

  const session = await stripe.billingPortal.sessions.create({
    customer: input.stripeCustomerId,
    return_url: `${origin}${returnPath}`,
  });

  return { url: session.url };
}

export async function retrieveCheckoutSession(
  sessionId: string,
): Promise<Stripe.Checkout.Session> {
  const stripe = getStripe();
  if (!stripe) {
    throw new Error("Stripe is not configured.");
  }

  return stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["subscription", "customer"],
  });
}

export function subscriptionPeriod(
  subscription: Stripe.Subscription,
): { readonly start: Date; readonly end: Date } | null {
  const item = subscription.items.data[0];
  const start = item?.current_period_start ?? subscription.start_date;
  const end = item?.current_period_end;
  if (typeof start !== "number" || typeof end !== "number") {
    return null;
  }
  return { start: new Date(start * 1000), end: new Date(end * 1000) };
}
