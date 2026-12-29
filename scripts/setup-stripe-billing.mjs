#!/usr/bin/env node
/**
 * Create (or reuse) the Pearl $29.99/month Stripe Product + Price used by Checkout,
 * plus the three one-time usage credit packs.
 *
 * Usage:
 *   STRIPE_SECRET_KEY=rk_... node scripts/setup-stripe-billing.mjs
 *
 * Prints STRIPE_PRICE_ID plus STRIPE_USAGE_PRICE_10_ID, STRIPE_USAGE_PRICE_25_ID,
 * and STRIPE_USAGE_PRICE_50_ID. Also prints a reminder to add the webhook endpoint
 * for /api/billing/webhook and to set STRIPE_WEBHOOK_SECRET.
 *
 * Lookup keys: pearl_monthly_2999, pearl_usage_10, pearl_usage_25, pearl_usage_50.
 * Older pearl_monthly_10 prices are left unused.
 */
import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY?.trim();
if (!key) {
  console.error("Set STRIPE_SECRET_KEY before running this script.");
  process.exit(1);
}

const stripe = new Stripe(key, { apiVersion: "2026-10-28.endive" });

const MONTHLY = {
  productName: "Pearl",
  lookupKey: "pearl_monthly_2999",
  unitAmount: 2999,
  envName: "STRIPE_PRICE_ID",
  description:
    "Pearl hosted agent — $29.99/month includes $10 of usage; overage billed via Metronome",
};

const PACKS = [
  {
    productName: "Pearl usage $10",
    lookupKey: "pearl_usage_10",
    unitAmount: 1000,
    envName: "STRIPE_USAGE_PRICE_10_ID",
    description: "Prepaid Pearl usage credits ($10). Does not reset monthly.",
  },
  {
    productName: "Pearl usage $25",
    lookupKey: "pearl_usage_25",
    unitAmount: 2500,
    envName: "STRIPE_USAGE_PRICE_25_ID",
    description: "Prepaid Pearl usage credits ($25). Does not reset monthly.",
  },
  {
    productName: "Pearl usage $50",
    lookupKey: "pearl_usage_50",
    unitAmount: 5000,
    envName: "STRIPE_USAGE_PRICE_50_ID",
    description: "Prepaid Pearl usage credits ($50). Does not reset monthly.",
  },
];

async function findPrice(lookupKey) {
  const existing = await stripe.prices.list({
    lookup_keys: [lookupKey],
    active: true,
    limit: 1,
  });
  return existing.data[0] ?? null;
}

async function findOrCreateProduct(name, description) {
  const products = await stripe.products.search({
    query: `name:"${name}"`,
    limit: 1,
  });
  if (products.data[0]?.id) {
    console.log(`Reusing product ${products.data[0].id} (${name})`);
    return products.data[0].id;
  }
  const product = await stripe.products.create({ name, description });
  console.log(`Created product ${product.id} (${name})`);
  return product.id;
}

async function ensurePrice(spec, recurring) {
  const existing = await findPrice(spec.lookupKey);
  if (existing) {
    console.log(`Reusing price ${existing.id} (${spec.lookupKey})`);
    return existing.id;
  }

  const productId = await findOrCreateProduct(spec.productName, spec.description);
  const price = await stripe.prices.create({
    product: productId,
    currency: "usd",
    unit_amount: spec.unitAmount,
    lookup_key: spec.lookupKey,
    ...(recurring ? { recurring: { interval: "month" } } : {}),
  });
  console.log(`Created price ${price.id} (${spec.lookupKey})`);
  return price.id;
}

async function main() {
  const monthlyPriceId = await ensurePrice(
    {
      productName: MONTHLY.productName,
      lookupKey: MONTHLY.lookupKey,
      unitAmount: MONTHLY.unitAmount,
      description: MONTHLY.description,
    },
    true,
  );

  const packPriceIds = [];
  for (const pack of PACKS) {
    packPriceIds.push({
      envName: pack.envName,
      priceId: await ensurePrice(pack, false),
    });
  }

  console.log("");
  console.log(`${MONTHLY.envName}=${monthlyPriceId}`);
  for (const pack of packPriceIds) {
    console.log(`${pack.envName}=${pack.priceId}`);
  }
  console.log("");
  console.log("Next:");
  console.log("1. Set STRIPE_PRICE_ID and the STRIPE_USAGE_PRICE_* ids on Vercel production and preview");
  console.log("2. Add a webhook endpoint to https://<host>/api/billing/webhook");
  console.log(
    "   Events: checkout.session.completed, checkout.session.async_payment_succeeded,",
  );
  console.log(
    "   customer.subscription.created/updated/deleted, invoice.paid, invoice.payment_failed,",
  );
  console.log(
    "   charge.dispute.created, charge.refunded, radar.early_fraud_warning.created",
  );
  console.log("3. Set STRIPE_WEBHOOK_SECRET from that endpoint");
  console.log("4. Create Metronome billable metric pearl_usage (sum cost_cents)");
  console.log("   with group key source, product, rate card, set METRONOME_* env");
  console.log("5. App Store Connect: set pearl_monthly to $29.99");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
