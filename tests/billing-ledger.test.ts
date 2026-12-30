import assert from "node:assert/strict";
import { test } from "node:test";

import {
  metronomeInvoiceCents,
  sandboxCostCents,
  usdToCents,
} from "../lib/billing/ledger.ts";
import {
  DEFAULT_TRIAL_CAP_CENTS,
  DEFAULT_USAGE_CAP_CENTS,
  INCLUDED_USAGE_CENTS,
  SUBSCRIPTION_PRICE_CENTS,
  blockMessage,
  getTrialCapCents,
  spendBlocksNextTurn,
  isEmailOnTrialAllowlist,
  WEB_SEARCH_FALLBACK_CENTS,
} from "../lib/billing/config.ts";

/** Mirrors `effectiveUsageCapCents` in lib/billing/accounts.ts (no DB import). */
function effectiveUsageCapCents(account: {
  readonly usageCapCents: number;
  readonly prepaidCreditCents: number | null | undefined;
}): number {
  return account.usageCapCents + Math.max(0, account.prepaidCreditCents ?? 0);
}

test("a turn hold blocks when the remaining cap cannot cover it", () => {
  // $9.60 of a $10 cap cannot reserve $0.50, so status must say blocked.
  assert.equal(spendBlocksNextTurn({
    spentCents: 960,
    reservedCents: 0,
    capCents: 1000,
  }), true);
  // Exactly enough for the hold is still allowed. The SQL check is strict >.
  assert.equal(spendBlocksNextTurn({
    spentCents: 950,
    reservedCents: 0,
    capCents: 1000,
  }), false);
  // An in-flight turn already holds its reservation.
  assert.equal(spendBlocksNextTurn({
    spentCents: 960,
    reservedCents: 0,
    capCents: 1000,
    inTurn: true,
  }), false);
  assert.equal(spendBlocksNextTurn({
    spentCents: 1000,
    reservedCents: 0,
    capCents: 1000,
    inTurn: true,
  }), true);
});

test("usdToCents rounds to nearest cent and rejects negatives", () => {
  assert.equal(usdToCents(0.019), 2);
  assert.equal(usdToCents(1.5), 150);
  assert.equal(usdToCents(-1), 0);
  assert.equal(usdToCents(null), 0);
  assert.equal(usdToCents(Number.NaN), 0);
});

test("sandboxCostCents scales with vCPU and duration", () => {
  const oneMinuteTwoCpu = sandboxCostCents({
    vcpus: 2,
    durationMs: 60_000,
  });
  assert.ok(oneMinuteTwoCpu > 0);
  const twoMinutes = sandboxCostCents({
    vcpus: 2,
    durationMs: 120_000,
  });
  assert.ok(twoMinutes >= oneMinuteTwoCpu * 2 - 1);
});

test("pricing defaults: $29.99 sub, $10 included, $100 spend cap, $5 free", () => {
  const previousFree = process.env.PEARL_FREE_CAP_CENTS;
  const previousTrial = process.env.PEARL_TRIAL_CAP_CENTS;
  delete process.env.PEARL_FREE_CAP_CENTS;
  delete process.env.PEARL_TRIAL_CAP_CENTS;
  try {
    assert.equal(SUBSCRIPTION_PRICE_CENTS, 2999);
    assert.equal(INCLUDED_USAGE_CENTS, 1000);
    assert.equal(DEFAULT_USAGE_CAP_CENTS, 10_000);
    assert.equal(DEFAULT_TRIAL_CAP_CENTS, 500);
    assert.equal(getTrialCapCents(), 500);
    assert.equal(WEB_SEARCH_FALLBACK_CENTS, 1);
  } finally {
    if (previousFree === undefined) {
      delete process.env.PEARL_FREE_CAP_CENTS;
    } else {
      process.env.PEARL_FREE_CAP_CENTS = previousFree;
    }
    if (previousTrial === undefined) {
      delete process.env.PEARL_TRIAL_CAP_CENTS;
    } else {
      process.env.PEARL_TRIAL_CAP_CENTS = previousTrial;
    }
  }
});

test("effectiveUsageCapCents adds prepaid credits to the base cap", () => {
  assert.equal(
    effectiveUsageCapCents({ usageCapCents: INCLUDED_USAGE_CENTS, prepaidCreditCents: 0 }),
    1000,
  );
  assert.equal(
    effectiveUsageCapCents({
      usageCapCents: INCLUDED_USAGE_CENTS,
      prepaidCreditCents: 2500,
    }),
    3500,
  );
  assert.equal(
    effectiveUsageCapCents({
      usageCapCents: DEFAULT_USAGE_CAP_CENTS,
      prepaidCreditCents: null,
    }),
    10_000,
  );
});

test("prepaid extra above the base cap is not invoiced to Metronome", () => {
  assert.equal(
    metronomeInvoiceCents({
      spentBeforeCents: 9_900,
      eventCents: 50,
      usageCapCents: 10_000,
      prepaidCreditCents: 0,
    }),
    50,
  );
  assert.equal(
    metronomeInvoiceCents({
      spentBeforeCents: 9_980,
      eventCents: 50,
      usageCapCents: 10_000,
      prepaidCreditCents: 1_000,
    }),
    20,
  );
  assert.equal(
    metronomeInvoiceCents({
      spentBeforeCents: 10_000,
      eventCents: 50,
      usageCapCents: 10_000,
      prepaidCreditCents: 1_000,
    }),
    0,
  );
});

test("block messages mention current pricing", () => {
  const previousFree = process.env.PEARL_FREE_CAP_CENTS;
  const previousTrial = process.env.PEARL_TRIAL_CAP_CENTS;
  delete process.env.PEARL_FREE_CAP_CENTS;
  delete process.env.PEARL_TRIAL_CAP_CENTS;
  try {
    assert.match(blockMessage("unpaid"), /\$29\.99/);
    assert.match(blockMessage("trial_cap_reached"), /\$5/);
    assert.match(blockMessage("trial_cap_reached"), /Subscribe/);
    assert.match(blockMessage("trial_cap_reached"), /fair-use allowance/);
    assert.match(blockMessage("cap_reached"), /usage spend cap/);
    assert.match(blockMessage("cap_reached"), /Billing/);
    assert.match(blockMessage("cap_reached"), /credit pack/);
    assert.match(blockMessage("cap_reached"), /raise your cap/);
    assert.doesNotMatch(blockMessage("cap_reached"), /App Store/);
  } finally {
    if (previousFree === undefined) {
      delete process.env.PEARL_FREE_CAP_CENTS;
    } else {
      process.env.PEARL_FREE_CAP_CENTS = previousFree;
    }
    if (previousTrial === undefined) {
      delete process.env.PEARL_TRIAL_CAP_CENTS;
    } else {
      process.env.PEARL_TRIAL_CAP_CENTS = previousTrial;
    }
  }
});

test("trial cap copy uses the configured free allowance", () => {
  const previousFree = process.env.PEARL_FREE_CAP_CENTS;
  const previousTrial = process.env.PEARL_TRIAL_CAP_CENTS;
  try {
    delete process.env.PEARL_FREE_CAP_CENTS;
    process.env.PEARL_TRIAL_CAP_CENTS = "2000";
    assert.equal(getTrialCapCents(), 2000);
    assert.match(blockMessage("trial_cap_reached"), /\$20/);
    assert.doesNotMatch(blockMessage("trial_cap_reached"), /\$5/);

    process.env.PEARL_FREE_CAP_CENTS = "750";
    process.env.PEARL_TRIAL_CAP_CENTS = "2000";
    assert.equal(getTrialCapCents(), 750);
    assert.match(blockMessage("trial_cap_reached"), /\$7\.50/);
  } finally {
    if (previousFree === undefined) {
      delete process.env.PEARL_FREE_CAP_CENTS;
    } else {
      process.env.PEARL_FREE_CAP_CENTS = previousFree;
    }
    if (previousTrial === undefined) {
      delete process.env.PEARL_TRIAL_CAP_CENTS;
    } else {
      process.env.PEARL_TRIAL_CAP_CENTS = previousTrial;
    }
  }
});

test("trial allowlist matches emails case-insensitively", () => {
  const previous = process.env.PEARL_TRIAL_ALLOWLIST;
  process.env.PEARL_TRIAL_ALLOWLIST = "Brennanwsmart@gmail.com, other@example.com";
  try {
    assert.equal(isEmailOnTrialAllowlist("brennanwsmart@gmail.com"), true);
    assert.equal(isEmailOnTrialAllowlist("Brennanwsmart@gmail.com"), true);
    assert.equal(isEmailOnTrialAllowlist("stranger@example.com"), false);
  } finally {
    if (previous === undefined) {
      delete process.env.PEARL_TRIAL_ALLOWLIST;
    } else {
      process.env.PEARL_TRIAL_ALLOWLIST = previous;
    }
  }
});
