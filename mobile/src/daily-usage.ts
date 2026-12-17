import { spendBlocksNextTurn } from "@/lib/billing/config";

import type { MobileBillingStatus } from "./billing-client";
import { formatSpendCents, formatSpendUsd, type MobileUsageSummary } from "./usage-client";

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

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

function resetLabel(periodEnd: string | null | undefined): string | null {
  if (!periodEnd) return null;
  const date = new Date(periodEnd);
  if (Number.isNaN(date.getTime())) return null;
  return `Resets ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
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

/** Explains a stopped turn when the next hold would exceed the period cap. */
export function usageCapReachedText(
  billing: Pick<
    MobileBillingStatus,
    "enabled" | "exempt" | "trial" | "usageCapCents" | "spentCents" | "reservedCents"
  > | null | undefined,
): string | null {
  if (!billing?.enabled || billing.exempt) return null;
  if (billing.usageCapCents == null || billing.usageCapCents <= 0) return null;
  const spentCents = Math.max(0, billing.spentCents ?? 0);
  const reservedCents = Math.max(0, billing.reservedCents ?? 0);
  if (!spendBlocksNextTurn({
    spentCents,
    reservedCents,
    capCents: billing.usageCapCents,
  })) {
    return null;
  }
  const figures = `${formatSpendCents(spentCents + reservedCents)} of ${formatSpendCents(billing.usageCapCents)} this period.`;
  if (billing.trial) {
    return `You’ve used this month’s included usage. ${figures}`;
  }
  return `You’ve reached your usage spend cap. ${figures}`;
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
    const reservedCents = Math.max(0, billing.reservedCents ?? 0);
    const spentCents = Math.max(0, billing.spentCents) + reservedCents;
    const capCents = billing.usageCapCents;
    const blocked = spendBlocksNextTurn({
      spentCents: billing.spentCents,
      reservedCents,
      capCents,
    });
    const rawPercent = capCents > 0 ? (spentCents / capCents) * 100 : 0;
    const percentUsed = Math.min(100, Math.max(0, Math.round(rawPercent)));
    const barPercent = spentCents > 0 && percentUsed < 3 ? 3 : percentUsed;
    const tone: DailyUsageSummary["tone"] =
      blocked || rawPercent >= 100
        ? "limit"
        : rawPercent >= 80
          ? "warning"
          : "default";

    return {
      planName,
      planDetail,
      hasDailyLimit: true,
      todayUsd,
      dailyLimitUsd: capCents / 100,
      percentUsed,
      barPercent,
      tone,
      headlineRight: `${percentUsed}% used`,
      detailLeft: `${formatSpendCents(spentCents)} of ${formatSpendCents(capCents)} this period`,
      detailRight: blocked
        ? "Cap reached"
        : resetLabel(billing.periodEnd ?? usage?.currentPeriod.end) ?? "",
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
