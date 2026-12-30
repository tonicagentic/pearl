import assert from "node:assert/strict";
import { test } from "node:test";

import {
  STRIPE_USAGE_PACKS,
  getStripeUsagePack,
  getStripeUsagePriceId,
  isStripeUsagePacksConfigured,
  stripeUsagePackCreditsByPriceId,
} from "../lib/billing/config.ts";

test("stripe usage packs match the StoreKit credit amounts", () => {
  assert.deepEqual(
    STRIPE_USAGE_PACKS.map((pack) => [pack.lookupKey, pack.creditCents, pack.unitAmount]),
    [
      ["pearl_usage_10", 1000, 1000],
      ["pearl_usage_25", 2500, 2500],
      ["pearl_usage_50", 5000, 5000],
    ],
  );
  assert.equal(getStripeUsagePack("pearl_usage_10")?.envName, "STRIPE_USAGE_PRICE_10_ID");
  assert.equal(getStripeUsagePack("pearl_monthly_2999"), null);
});

test("stripe usage pack price ids come from env", () => {
  const previous = {
    STRIPE_USAGE_PRICE_10_ID: process.env.STRIPE_USAGE_PRICE_10_ID,
    STRIPE_USAGE_PRICE_25_ID: process.env.STRIPE_USAGE_PRICE_25_ID,
    STRIPE_USAGE_PRICE_50_ID: process.env.STRIPE_USAGE_PRICE_50_ID,
  };
  process.env.STRIPE_USAGE_PRICE_10_ID = "price_10";
  process.env.STRIPE_USAGE_PRICE_25_ID = "price_25";
  process.env.STRIPE_USAGE_PRICE_50_ID = "price_50";
  try {
    assert.equal(isStripeUsagePacksConfigured(), true);
    assert.equal(getStripeUsagePriceId("pearl_usage_25"), "price_25");
    assert.deepEqual(stripeUsagePackCreditsByPriceId(), {
      price_10: 1000,
      price_25: 2500,
      price_50: 5000,
    });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
