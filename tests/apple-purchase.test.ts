import assert from "node:assert/strict";
import { test } from "node:test";

import { appleConsumableRefundId } from "../lib/billing/apple-purchase.ts";
import {
  DEFAULT_APPLE_IAP_SUBSCRIPTION_ID,
  DEFAULT_APPLE_USAGE_PACKS,
} from "../lib/billing/config.ts";
import {
  APPLE_IAP_SUBSCRIPTION_ID,
  APPLE_USAGE_PACKS,
} from "../mobile/src/iap-products.ts";

test("consumable refund ids stay stable so a replayed notification is a no-op", () => {
  assert.equal(appleConsumableRefundId("1000001"), "refund:1000001");
  assert.equal(
    appleConsumableRefundId("1000001"),
    appleConsumableRefundId("1000001"),
  );
  assert.notEqual(appleConsumableRefundId("1000001"), "1000001");
});

test("mobile StoreKit product ids match the server billing defaults", () => {
  assert.equal(APPLE_IAP_SUBSCRIPTION_ID, DEFAULT_APPLE_IAP_SUBSCRIPTION_ID);
  assert.deepEqual(
    Object.fromEntries(
      APPLE_USAGE_PACKS.map((pack) => [pack.productId, pack.creditCents]),
    ),
    DEFAULT_APPLE_USAGE_PACKS,
  );
});
