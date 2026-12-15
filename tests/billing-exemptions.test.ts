import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Pool } from "pg";

import { getBillingAccess } from "../lib/billing/accounts.ts";
import { applyAppleConsumable, applyAppleSubscription } from "../lib/billing/apple.ts";
import { recordUsage } from "../lib/billing/ledger.ts";
import { handleStripeEvent } from "../lib/billing/webhooks.ts";
import { getDb } from "../lib/db/client.ts";
import { APPLE_IAP_SUBSCRIPTION_ID, APPLE_USAGE_PACKS } from "../mobile/src/iap-products.ts";

// Run with PEARL_TEST_POSTGRES=1 against a migrated local Pearl database.
test("legacy free passes become capped trials and can upgrade via Apple", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async (t) => {
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL!).hostname));
  Object.assign(process.env, {
    PEARL_BILLING: "on", PEARL_TRIAL_CAP_CENTS: "2000",
    BETTER_AUTH_SECRET: "test-only", KV_REST_API_URL: "test", KV_REST_API_TOKEN: "test",
    STRIPE_SECRET_KEY: "test", STRIPE_WEBHOOK_SECRET: "test", STRIPE_PRICE_ID: "test",
    APPLE_IAP_SUBSCRIPTION_ID: "", APPLE_IAP_USAGE_PRODUCT_IDS: "",
    VERCEL_ENV: "production", APPLE_IAP_SANDBOX_USER_IDS: "old",
  });
  const pool = (getDb() as unknown as { $client: Pool }).$client;
  const client = await pool.connect();
  t.after(async () => {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  });
  t.mock.method(pool, "query", client.query.bind(client));
  await client.query("BEGIN; SET LOCAL search_path = pg_temp");
  // Copy only the structure, omitting CHECKs so we can seed the pre-0082 state.
  for (const table of ["user", "billing_account", "usage_event", "usage_reservation", "apple_iap_transaction"]) {
    await client.query(`CREATE TEMP TABLE "${table}" (LIKE public."${table}" INCLUDING DEFAULTS INCLUDING INDEXES)`);
  }
  await client.query(`
    INSERT INTO "user" (id, name, email, billing_exempt)
      VALUES ('old', 'Old', 'old@example.com', true);
    INSERT INTO usage_event (id, user_id, idempotency_key, source, period_start, cost_cents, billable)
      VALUES ('event', 'old', 'event', 'model', date_trunc('month', now() AT TIME ZONE 'UTC'), 2000, false);
  `);
  await client.query(await readFile("lib/db/migrations/0082_retire_billing_exemptions.sql", "utf8"));
  await client.query(`INSERT INTO "user" (id, name, email) VALUES ('new', 'New', 'new@example.com')`);
  const fresh = await getBillingAccess("new");
  assert.ok(fresh.trial && fresh.allowed && !fresh.exempt);
  const capped = await getBillingAccess("old");
  assert.ok(capped.trial && !capped.allowed && !capped.exempt);
  assert.equal(capped.reason, "trial_cap_reached");

  // Exercise fulfillment after signature verification, without a StoreKit purchase.
  const subscription = {
    productId: APPLE_IAP_SUBSCRIPTION_ID, transactionId: "sub", originalTransactionId: "sub",
    purchaseDate: Date.now(), expiresDate: Date.now() + 86_400_000,
  };
  const sandbox = { ...subscription, environment: "Sandbox" };
  await assert.rejects(applyAppleSubscription({ userId: "new", transaction: sandbox }), /not enabled/);
  await applyAppleSubscription({ userId: "old", transaction: sandbox });
  const paid = await getBillingAccess("old");
  assert.ok(paid.allowed && paid.hasAppleSubscription && paid.appleSandbox && !paid.trial);
  assert.equal(paid.usageCapCents, 1000);
  assert.equal(paid.spentCents, 0);
  let credits = 0;
  for (const { productId, creditCents } of APPLE_USAGE_PACKS) {
    const input = { userId: "old", transaction: { productId, transactionId: productId, environment: "Sandbox" } };
    await applyAppleConsumable(input);
    await applyAppleConsumable(input);
    credits += creditCents;
    assert.equal((await getBillingAccess("old")).prepaidCreditCents, credits);
  }
  await recordUsage({ userId: "old", idempotencyKey: "test", source: "model", costCents: 100 });
  assert.equal((await getBillingAccess("old")).spentCents, 100);
  assert.equal((await client.query("SELECT * FROM usage_event WHERE billable")).rowCount, 0);
  process.env.APPLE_IAP_SANDBOX_USER_IDS = "";
  assert.equal((await getBillingAccess("old")).reason, "trial_cap_reached");
  process.env.APPLE_IAP_SANDBOX_USER_IDS = "old";
  await client.query("UPDATE billing_account SET period_end = now() - interval '1 minute'");
  assert.equal((await getBillingAccess("old")).reason, "trial_cap_reached");

  const live = { ...subscription, transactionId: "live", originalTransactionId: "live", environment: "Production" };
  await applyAppleSubscription({ userId: "old", transaction: live });
  const switched = await getBillingAccess("old");
  assert.ok(switched.allowed && !switched.appleSandbox);
  assert.equal(switched.prepaidCreditCents, 0);
  await assert.rejects(applyAppleSubscription({ userId: "old", transaction: sandbox }), /cannot replace/);
  const pack = { productId: APPLE_USAGE_PACKS[0].productId, transactionId: "extra", environment: "Sandbox" };
  await assert.rejects(applyAppleConsumable({ userId: "old", transaction: pack }), /environment/);

  process.env.APPLE_IAP_SANDBOX_USER_IDS = "new";
  await applyAppleSubscription({ userId: "new", transaction: { ...sandbox, transactionId: "sub2", originalTransactionId: "sub2" } });
  await applyAppleConsumable({ userId: "new", transaction: pack });
  await handleStripeEvent({
    type: "checkout.session.completed",
    data: { object: { mode: "subscription", payment_status: "paid", client_reference_id: "new", customer: "stripe" } },
  });
  const stripe = await getBillingAccess("new");
  assert.equal(stripe.paymentProvider, "stripe");
  assert.equal(stripe.prepaidCreditCents, 0);
  assert.equal(stripe.appleSandbox, false);
  await assert.rejects(client.query(`UPDATE "user" SET billing_exempt = true`), {
    code: "23514", constraint: "user_no_billing_exemptions",
  });
});
