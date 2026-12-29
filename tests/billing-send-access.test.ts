import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assertWebBillingAllowsSend,
  billingBlocksSend,
  billingStopMessage,
} from "../lib/billing/send-access.ts";

const allowance =
  "You used this month’s $5 fair-use allowance. Subscribe to Pearl for higher limits and the full model catalog, or wait until next month.";

test("billingBlocksSend matches mobile billingReady for paid and free accounts", () => {
  assert.equal(billingBlocksSend(null), false);
  assert.equal(billingBlocksSend({ enabled: false, allowed: false }), false);
  assert.equal(billingBlocksSend({ enabled: true, exempt: true, allowed: false }), false);
  assert.equal(billingBlocksSend({ enabled: true, guest: true, allowed: false }), false);
  assert.equal(billingBlocksSend({ enabled: true, allowed: true }), false);
  assert.equal(billingBlocksSend({ enabled: true, allowed: false }), true);
});

test("billingStopMessage uses the status message only when spend is not allowed", () => {
  assert.equal(billingStopMessage({ allowed: true, message: allowance }), null);
  assert.equal(billingStopMessage({ allowed: false, message: allowance }), allowance);
  assert.equal(billingStopMessage({ allowed: false, message: "bearer secret" }), null);
});

test("assertWebBillingAllowsSend refuses a blocked account and fails open otherwise", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      enabled: true,
      allowed: false,
      exempt: false,
      guest: false,
      message: allowance,
    }),
  );
  await assert.rejects(() => assertWebBillingAllowsSend(), { message: allowance });

  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ enabled: true, allowed: true, message: null }),
  );
  await assertWebBillingAllowsSend();

  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("offline");
  });
  await assertWebBillingAllowsSend();
});
