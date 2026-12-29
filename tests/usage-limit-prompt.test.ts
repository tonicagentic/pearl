import assert from "node:assert/strict";
import { test } from "node:test";

import {
  nextUsageCapCents,
  usageLimitPrompt,
  USAGE_CAP_CEILING_CENTS,
  type UsageLimitStatus,
} from "../lib/billing/usage-limit-prompt.ts";

const periodEnd = "2026-04-01T00:00:00.000Z";

function status(overrides: UsageLimitStatus = {}): UsageLimitStatus {
  return {
    allowed: false,
    enabled: true,
    exempt: false,
    usageCapCents: 10_000,
    spentCents: 10_000,
    periodEnd,
    ...overrides,
  };
}

test("usageLimitPrompt stays empty when billing is off, exempt, or still allowed", () => {
  assert.equal(usageLimitPrompt(null, "web"), null);
  assert.equal(usageLimitPrompt(undefined, "web"), null);
  assert.equal(
    usageLimitPrompt(status({ enabled: false, reason: "cap_reached" }), "web"),
    null,
  );
  assert.equal(
    usageLimitPrompt(status({ exempt: true, reason: "cap_reached" }), "web"),
    null,
  );
  assert.equal(
    usageLimitPrompt(status({ allowed: true, reason: "cap_reached" }), "web"),
    null,
  );
  assert.equal(
    usageLimitPrompt(status({ reason: "payment_failed" }), "web"),
    null,
  );
  assert.equal(
    usageLimitPrompt(status({ reason: "unpaid" }), "ios"),
    null,
  );
});

test("trial cap offers an upgrade", () => {
  const prompt = usageLimitPrompt(
    status({ reason: "trial_cap_reached", trial: true, usageCapCents: 2_000, spentCents: 2_000 }),
    "web",
  );
  assert.equal(prompt?.kind, "upgrade");
  assert.equal(prompt?.title, "You’ve used this month’s included usage.");
  if (prompt?.kind === "upgrade") {
    assert.equal(prompt.actionLabel, "Upgrade");
    assert.match(prompt.detail, /Resets Apr 1/);
  }
});

test("stripe cap offers $25, $50, and $100 raises plus settings", () => {
  const prompt = usageLimitPrompt(
    status({ reason: "cap_reached", canManageCap: true, paymentProvider: "stripe" }),
    "web",
  );
  assert.equal(prompt?.kind, "raise-cap");
  assert.match(prompt?.detail ?? "", /\$100 of \$100 this period/);
  assert.match(prompt?.detail ?? "", /Resets Apr 1/);
  assert.match(prompt?.detail ?? "", /bill to your card|credit pack/);
  if (prompt?.kind !== "raise-cap") return;
  assert.equal(prompt.settingsHref, "/settings/usage");
  assert.equal(prompt.packRail, "stripe");
  assert.deepEqual(
    prompt.packs.map((pack) => pack.lookupKey),
    ["pearl_usage_10", "pearl_usage_25", "pearl_usage_50"],
  );
  assert.deepEqual(
    prompt.increments.map((increment) => [increment.label, increment.nextCapCents]),
    [
      ["Add $25", 12_500],
      ["Add $50", 15_000],
      ["Add $100", 20_000],
    ],
  );
});

test("mobile stripe settings link opens billing", () => {
  const prompt = usageLimitPrompt(
    status({ reason: "cap_reached", canManageCap: true }),
    "android",
  );
  assert.equal(prompt?.kind, "raise-cap");
  if (prompt?.kind === "raise-cap") {
    assert.equal(prompt.settingsHref, "/settings/billing");
  }
});

test("cap increments stop at the ceiling", () => {
  const current = USAGE_CAP_CEILING_CENTS - 3_000;
  assert.equal(nextUsageCapCents(current, 2_500), current + 2_500);
  assert.equal(nextUsageCapCents(current, 5_000), null);
  const prompt = usageLimitPrompt(
    status({
      reason: "cap_reached",
      canManageCap: true,
      usageCapCents: current,
      spentCents: current,
    }),
    "web",
  );
  if (prompt?.kind !== "raise-cap") {
    assert.fail("expected a raise-cap prompt");
  }
  assert.deepEqual(
    prompt.increments.map((increment) => increment.label),
    ["Add $25"],
  );
  assert.equal(
    usageLimitPrompt(
      status({
        reason: "cap_reached",
        canManageCap: true,
        usageCapCents: USAGE_CAP_CEILING_CENTS,
        spentCents: USAGE_CAP_CEILING_CENTS,
      }),
      "web",
    )?.kind,
    "raise-cap",
  );
});

test("apple subscription with a stripe cap still raises the cap", () => {
  const prompt = usageLimitPrompt(
    status({
      reason: "cap_reached",
      canManageCap: true,
      paymentProvider: "apple",
      hasAppleSubscription: true,
      hasExtendedUsageBilling: true,
    }),
    "ios",
  );
  assert.equal(prompt?.kind, "raise-cap");
});

test("ios apple cap offers packs; web offers Stripe packs", () => {
  const apple = status({
    reason: "cap_reached",
    canManageCap: false,
    paymentProvider: "apple",
    hasAppleSubscription: true,
    hasExtendedUsageBilling: false,
    usageCapCents: 1_000,
    spentCents: 1_000,
  });
  const ios = usageLimitPrompt(apple, "ios");
  assert.equal(ios?.kind, "apple-packs");
  assert.match(ios?.detail ?? "", /App Store credit pack/);
  const web = usageLimitPrompt(apple, "web");
  assert.equal(web?.kind, "stripe-packs");
  assert.match(web?.detail ?? "", /credit pack/);
  if (web?.kind === "stripe-packs") {
    assert.equal(web.offerExtendedUsage, true);
    assert.equal(web.actionLabel, "Enable automatic usage billing");
    assert.equal(web.packs.length, 3);
  }
  const android = usageLimitPrompt(
    status({
      reason: "cap_reached",
      canManageCap: false,
      paymentProvider: "stripe",
    }),
    "android",
  );
  assert.equal(android?.kind, "stripe-packs");
});
