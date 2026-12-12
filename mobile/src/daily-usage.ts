import type { MobileBillingStatus } from "./billing-client";
import { formatSpendCents, formatSpendUsd, type MobileUsageSummary } from "./usage-client";

const MS_PER_DAY = 86_400_000;
const DEFAULT_PERIOD_DAYS = 30;

export type DailyUsageSummary = {
  readonly planName: string;
  readonly planDetail: string;
  readonly hasDailyLimit: boolean;
  readonly todayUsd: number;
  readonly dailyLimitUsd: number | null;
  readonly percentUsed: number;
  readonly barPercent: number;
  readonly tone: "default" | "warning" | "limit";
  readonly headlineRight: string;
  readonly detailLeft: string;
  readonly detailRight: string;
};

function periodDayCount(
  periodStart: string | null | undefined,
  periodEnd: string | null | undefined,
): number {
  if (!periodStart || !periodEnd) return DEFAULT_PERIOD_DAYS;
  const startMs = Date.parse(periodStart);
  const endMs = Date.parse(periodEnd);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return DEFAULT_PERIOD_DAYS;
  }
  const days = Math.round((endMs - startMs) / MS_PER_DAY);
  return Math.max(1, Math.min(366, days));
}

function readTodayUsd(
  usage: MobileUsageSummary | null | undefined,
  now: Date,
): number {
  if (!usage) return 0;
  if (
    usage.today &&
    typeof usage.today.totalUsd === "number" &&
    Number.isFinite(usage.today.totalUsd) &&
    usage.today.totalUsd >= 0
  ) {
    return usage.today.totalUsd;
  }
  const todayKey = now.toISOString().slice(0, 10);
  const row = usage.models.byDay.find((entry) => entry.day === todayKey);
  if (row && typeof row.costUsd === "number" && Number.isFinite(row.costUsd) && row.costUsd >= 0) {
    return row.costUsd;
  }
  return 0;
}

function formatWholeDollars(cents: number | null | undefined): string {
  if (cents == null) return "—";
  return `$${(cents / 100).toFixed(0)}`;
}

export function billingPlanName(status: MobileBillingStatus | null): string {
  if (!status) return "Plan";
  if (!status.enabled) return "Local plan";
  if (status.exempt) return "Free pass";
  if (status.trial) return "Free plan";
  if (status.needsCheckout) return "No active plan";
  if (status.paymentProvider === "apple") return "Pearl Monthly";
  return "Pearl Monthly";
}

export function billingPlanDetail(status: MobileBillingStatus | null): string {
  if (!status) return "Manage plan";
  if (!status.enabled) return "Billing off";
  if (status.exempt) return "Free pass";
  if (status.trial) {
    if (status.reason === "trial_cap_reached") return "Allowance used — upgrade";
    if (status.remainingCents != null) {
      return `${formatWholeDollars(status.remainingCents)} left · trial`;
    }
    return `${formatWholeDollars(status.spentCents)} of ${formatWholeDollars(status.usageCapCents)} trial`;
  }
  if (status.needsCheckout) return "Subscribe";
  if (status.remainingCents != null) {
    return `${formatWholeDollars(status.remainingCents)} left`;
  }
  return `${formatWholeDollars(status.spentCents)} of ${formatWholeDollars(status.usageCapCents)}`;
}

export function computeDailyUsageSummary(
  billing: MobileBillingStatus | null,
  usage: MobileUsageSummary | null,
  now = new Date(),
): DailyUsageSummary {
  const planName = billingPlanName(billing);
  const planDetail = billingPlanDetail(billing);
  const todayUsd = readTodayUsd(usage, now);

  if (
    billing &&
    billing.enabled &&
    !billing.exempt &&
    billing.usageCapCents != null &&
    billing.usageCapCents > 0
  ) {
    const days = periodDayCount(
      billing.periodStart ?? usage?.currentPeriod.start,
      billing.periodEnd ?? usage?.currentPeriod.end,
    );
    const dailyLimitCents = Math.max(1, Math.round(billing.usageCapCents / days));
    const dailyLimitUsd = dailyLimitCents / 100;
    const rawPercent = dailyLimitUsd > 0 ? (todayUsd / dailyLimitUsd) * 100 : 0;
    const percentUsed = Math.min(100, Math.max(0, Math.round(rawPercent)));
    const barPercent =
      todayUsd > 0 && percentUsed < 3 ? 3 : percentUsed;
    const tone: DailyUsageSummary["tone"] =
      rawPercent >= 100 ? "limit" : rawPercent >= 80 ? "warning" : "default";

    return {
      planName,
      planDetail,
      hasDailyLimit: true,
      todayUsd,
      dailyLimitUsd,
      percentUsed,
      barPercent,
      tone,
      headlineRight: `${percentUsed}% used`,
      detailLeft: `${formatSpendUsd(todayUsd)} of ${formatSpendCents(dailyLimitCents)} daily limit`,
      detailRight: rawPercent >= 100 ? "Daily limit reached" : "Resets daily",
    };
  }

  return {
    planName,
    planDetail,
    hasDailyLimit: false,
    todayUsd,
    dailyLimitUsd: null,
    percentUsed: 0,
    barPercent: 0,
    tone: "default",
    headlineRight: billing?.exempt || billing?.enabled === false ? "Unlimited" : "—",
    detailLeft: `${formatSpendUsd(todayUsd)} used today`,
    detailRight: billing?.exempt || billing?.enabled === false ? "No daily limit" : "",
  };
}
