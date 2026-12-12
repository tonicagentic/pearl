import type { MobileBillingStatus } from "../src/billing-client";
import { computeDailyUsageSummary } from "../src/daily-usage";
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

  it("computes percentage used from today's ledger spend and period daily cap", () => {
    const result = computeDailyUsageSummary(
      makeBilling({ usageCapCents: 3000 }), // $30 / 30 days = $1.00/day
      makeUsage({
        today: {
          start: "2026-12-12T00:00:00.000Z",
          totalUsd: 0.42,
          totalCents: 42,
        },
      }),
      now,
    );

    expect(result.planName).toBe("Free plan");
    expect(result.hasDailyLimit).toBe(true);
    expect(result.percentUsed).toBe(42);
    expect(result.barPercent).toBe(42);
    expect(result.tone).toBe("default");
    expect(result.headlineRight).toBe("42% used");
    expect(result.detailLeft).toBe("$0.42 of $1.00 daily limit");
  });

  it("falls back to models.byDay when today ledger summary is absent", () => {
    const result = computeDailyUsageSummary(
      makeBilling({ usageCapCents: 3000 }),
      makeUsage({
        models: {
          ...makeUsage().models,
          byDay: [
            {
              day: "2026-12-12",
              costUsd: 0.85,
              modelCalls: 3,
              inputTokens: 1000,
              outputTokens: 500,
              cacheReadTokens: 0,
              cacheWriteTokens: 0,
            },
          ],
        },
      }),
      now,
    );

    expect(result.percentUsed).toBe(85);
    expect(result.tone).toBe("warning");
    expect(result.headlineRight).toBe("85% used");
  });

  it("caps progress bar at 100% and marks limit reached when exceeded", () => {
    const result = computeDailyUsageSummary(
      makeBilling({ usageCapCents: 3000 }),
      makeUsage({
        today: {
          start: "2026-12-12T00:00:00.000Z",
          totalUsd: 1.5,
          totalCents: 150,
        },
      }),
      now,
    );

    expect(result.percentUsed).toBe(100);
    expect(result.tone).toBe("limit");
    expect(result.detailRight).toBe("Daily limit reached");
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
