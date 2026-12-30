import { and, eq, isNull, sql } from "drizzle-orm";
import type Stripe from "stripe";

import {
  getBillingAccount,
  getUserBillingFlags,
  hasActivePlan,
  upsertBillingAccount,
} from "@/lib/billing/accounts";
import {
  getStripeUsagePack,
  stripeUsagePackCreditsByPriceId,
} from "@/lib/billing/config";
import { getStripe } from "@/lib/billing/stripe";
import { db } from "@/lib/db/client";
import { billingAccount, stripeUsagePackPurchase } from "@/lib/db/schema";

function paymentIntentIdOf(
  paymentIntent: string | Stripe.PaymentIntent | null | undefined,
): string | null {
  if (!paymentIntent) return null;
  if (typeof paymentIntent === "string") return paymentIntent;
  return paymentIntent.id;
}

async function resolvePaymentIntentId(
  session: Stripe.Checkout.Session,
): Promise<string | null> {
  const direct = paymentIntentIdOf(session.payment_intent);
  if (direct) return direct;
  const stripe = getStripe();
  if (!stripe) return null;
  const full = await stripe.checkout.sessions.retrieve(session.id);
  return paymentIntentIdOf(full.payment_intent);
}

function customerIdOf(
  customer: string | Stripe.Customer | Stripe.DeletedCustomer | null,
): string | null {
  if (!customer) return null;
  if (typeof customer === "string") return customer;
  if ("deleted" in customer && customer.deleted) return null;
  return customer.id;
}

async function resolvePackFromSession(
  session: Stripe.Checkout.Session,
): Promise<{
  readonly priceId: string;
  readonly lookupKey: string;
  readonly creditCents: number;
} | null> {
  const lookupFromMeta =
    typeof session.metadata?.lookupKey === "string"
      ? session.metadata.lookupKey
      : null;
  const packFromMeta = lookupFromMeta ? getStripeUsagePack(lookupFromMeta) : null;

  const stripe = getStripe();
  let priceId: string | null = null;
  if (stripe) {
    const lineItems = await stripe.checkout.sessions.listLineItems(session.id, {
      limit: 1,
    });
    const price = lineItems.data[0]?.price;
    priceId = typeof price === "string" ? price : (price?.id ?? null);
  }

  if (priceId) {
    const creditCents = stripeUsagePackCreditsByPriceId()[priceId];
    if (creditCents != null) {
      return {
        priceId,
        lookupKey: packFromMeta?.lookupKey ?? lookupFromMeta ?? priceId,
        creditCents,
      };
    }
  }

  if (packFromMeta) {
    return {
      priceId: priceId ?? packFromMeta.lookupKey,
      lookupKey: packFromMeta.lookupKey,
      creditCents: packFromMeta.creditCents,
    };
  }

  return null;
}

/**
 * Credit prepaid usage from a paid one-time Checkout session.
 * Retries are ignored once the session id is recorded.
 */
export async function fulfillStripeUsagePackCheckout(
  session: Stripe.Checkout.Session,
): Promise<void> {
  if (session.mode !== "payment") {
    return;
  }
  if (session.metadata?.purpose !== "usage_pack") {
    return;
  }
  if (
    session.payment_status !== "paid" &&
    session.payment_status !== "no_payment_required"
  ) {
    return;
  }

  const userId =
    session.client_reference_id ||
    (typeof session.metadata?.userId === "string"
      ? session.metadata.userId
      : null);
  if (!userId) {
    return;
  }

  const flags = await getUserBillingFlags(userId);
  if (!flags || flags.exempt) {
    return;
  }

  const account = await getBillingAccount(userId);
  if (!account || !hasActivePlan(account)) {
    return;
  }

  const pack = await resolvePackFromSession(session);
  if (!pack) {
    console.error(
      "[billing/usage-packs] checkout session missing pack price",
      session.id,
    );
    return;
  }

  const inserted = await db
    .insert(stripeUsagePackPurchase)
    .values({
      sessionId: session.id,
      userId,
      priceId: pack.priceId,
      lookupKey: pack.lookupKey,
      creditCents: pack.creditCents,
      paymentIntentId: await resolvePaymentIntentId(session),
    })
    .onConflictDoNothing()
    .returning({ sessionId: stripeUsagePackPurchase.sessionId });

  if (inserted.length === 0) {
    return;
  }

  await db
    .update(billingAccount)
    .set({
      prepaidCreditCents: sql`${billingAccount.prepaidCreditCents} + ${pack.creditCents}`,
      updatedAt: new Date(),
    })
    .where(eq(billingAccount.userId, userId));

  const stripeCustomerId = customerIdOf(session.customer);
  if (stripeCustomerId && !account.stripeCustomerId) {
    await upsertBillingAccount({
      userId,
      stripeCustomerId,
      status: account.status,
      paymentProvider: account.paymentProvider === "apple" ? "apple" : "stripe",
      appleOriginalTransactionId: account.appleOriginalTransactionId,
      appleProductId: account.appleProductId,
      appleEnvironment: account.appleEnvironment,
    });
  }
}

/** Reverse prepaid credits when a pack charge is refunded. */
export async function refundStripeUsagePackCharge(
  charge: Stripe.Charge,
): Promise<boolean> {
  const paymentIntentId = paymentIntentIdOf(charge.payment_intent);
  if (!paymentIntentId) {
    return false;
  }

  const [row] = await db
    .select()
    .from(stripeUsagePackPurchase)
    .where(
      and(
        eq(stripeUsagePackPurchase.paymentIntentId, paymentIntentId),
        isNull(stripeUsagePackPurchase.refundedAt),
      ),
    )
    .limit(1);
  if (!row) {
    return false;
  }

  await db
    .update(billingAccount)
    .set({
      prepaidCreditCents: sql`greatest(0, ${billingAccount.prepaidCreditCents} - ${row.creditCents})`,
      updatedAt: new Date(),
    })
    .where(eq(billingAccount.userId, row.userId));

  await db
    .update(stripeUsagePackPurchase)
    .set({ refundedAt: new Date() })
    .where(eq(stripeUsagePackPurchase.sessionId, row.sessionId));

  return true;
}
