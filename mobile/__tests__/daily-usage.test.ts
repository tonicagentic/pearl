import type { MobileBillingStatus } from "../src/billing-client";
import { computeDailyUsageSummary, usageCapReachedText } from "../src/daily-usage";
import type { MobileUsageSummary } from "../src/usage-client";

function makeBilling(
  overrides: Partial<MobileBillingStatus> = {},
): MobileBillingStatus {
  return {
    enabled: true,
    allowed: true,
    exempt: false,
    trial: true,
    needsCheckout: false,
    reason: null,
    message: null,
    usageCapCents: 3000,
    spentCents: 150,
    remainingCents: 2850,
    hasPortal: false,
    periodStart: "2026-12-01T00:00:00.000Z",
    periodEnd: "2026-12-31T00:00:00.000Z",
    bySource: [],
    ...overrides,
  };
}

function makeUsage(
  overrides: Partial<MobileUsageSummary> = {},
): MobileUsageSummary {
  return {
    filter: {
      preset: "cycle",
      periodStart: null,
      from: null,
      to: null,
      label: "This cycle",
    },
    currentPeriod: {
      start: "2026-12-01T00:00:00.000Z",
      end: "2026-12-31T00:00:00.000Z",
    },
    periods: [],
    totalUsd: 1.5,
    totalCents: 150,
    bySource: [],
    ledger: { totalUsd: 1.5, totalCents: 150, bySource: [] },
    models: {
      totals: {
        modelCalls: 2,
        inputTokens: 1000,
        outputTokens: 500,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costUsd: 1.5,
      },
      turns: 2,
      byDay: [],
      byModel: [],
    },
    ...overrides,
  };
}

describe("computeDailyUsageSummary", () => {
  const now = new Date("2026-12-12T18:00:00.000Z");

  it("measures the period cap, not today's pace", () => {
    const result = computeDailyUsageSummary(
      makeBilling({ usageCapCents: 1000, spentCents: 960, remainingCents: 40 }),
      makeUsage({
        today: {
          start: "2026-12-12T00:00:00.000Z",
          totalUsd: 0,
          totalCents: 0,
        },
      }),
      now,
    );

    expect(result.planName).toBe("Free plan");
    expect(result.hasDailyLimit).toBe(true);
    expect(result.percentUsed).toBe(96);
    expect(result.barPercent).toBe(96);
    expect(result.tone).toBe("limit");
    expect(result.headlineRight).toBe("96% used");
    expect(result.detailLeft).toBe("$9.60 of $10.00 this period");
    expect(result.detailRight).toBe("Cap reached");
  });

  it("warns as period spend nears the cap", () => {
    const result = computeDailyUsageSummary(
      makeBilling({ usageCapCents: 1000, spentCents: 850, remainingCents: 150 }),
      makeUsage(),
      now,
    );

    expect(result.percentUsed).toBe(85);
    expect(result.tone).toBe("warning");
    expect(result.headlineRight).toBe("85% used");
    expect(result.detailRight).toBe("Resets Dec 31");
  });

  it("caps progress bar at 100% when the period cap is exceeded", () => {
    const result = computeDailyUsageSummary(
      makeBilling({ usageCapCents: 3000, spentCents: 3200, remainingCents: 0 }),
      makeUsage(),
      now,
    );

    expect(result.percentUsed).toBe(100);
    expect(result.tone).toBe("limit");
    expect(result.detailRight).toBe("Cap reached");
  });

  it("shows unlimited state for billing-exempt free pass accounts", () => {
    const result = computeDailyUsageSummary(
      makeBilling({ exempt: true, trial: false, usageCapCents: null }),
      makeUsage({
        today: {
          start: "2026-12-12T00:00:00.000Z",
          totalUsd: 0.25,
          totalCents: 25,
        },
      }),
      now,
    );

    expect(result.planName).toBe("Free pass");
    expect(result.hasDailyLimit).toBe(false);
    expect(result.headlineRight).toBe("Unlimited");
    expect(result.detailLeft).toBe("$0.25 used today");
  });
});

describe("usageCapReachedText", () => {
  it("names the cap when the next hold would exceed it", () => {
    expect(usageCapReachedText(makeBilling({
      trial: false,
      allowed: true,
      usageCapCents: 1000,
      spentCents: 960,
      remainingCents: 40,
    }))).toBe("You’ve reached your usage spend cap. $9.60 of $10.00 this period.");
  });

  it("stays quiet when the remaining cap covers a turn", () => {
    expect(usageCapReachedText(makeBilling({
      trial: false,
      usageCapCents: 1000,
      spentCents: 400,
      remainingCents: 600,
    }))).toBeNull();
  });

  it("uses the trial sentence on a friend trial", () => {
    expect(usageCapReachedText(makeBilling({
      trial: true,
      usageCapCents: 2000,
      spentCents: 2000,
      remainingCents: 0,
    }))).toBe("You’ve used this month’s included usage. $20.00 of $20.00 this period.");
  });
});
