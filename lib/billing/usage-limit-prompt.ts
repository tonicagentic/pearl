/**
 * What the chat should show when a signed-in account cannot spend.
 * Billing-off, exempt, and still-allowed accounts get no prompt.
 * Unpaid, failed-payment, and guest stops stay on their existing notices.
 */

export const USAGE_CAP_CEILING_CENTS = 100_000_000;
export const USAGE_CAP_ADD_CENTS = [2_500, 5_000, 10_000] as const;

export const USAGE_PACK_OFFERS = [
  { lookupKey: "pearl_usage_10", creditCents: 1000, label: "$10 usage credits" },
  { lookupKey: "pearl_usage_25", creditCents: 2500, label: "$25 usage credits" },
  { lookupKey: "pearl_usage_50", creditCents: 5000, label: "$50 usage credits" },
] as const;

export type UsageLimitPlatform = "web" | "ios" | "android";

export type UsageLimitStatus = {
  readonly enabled?: boolean;
  readonly allowed?: boolean;
  readonly exempt?: boolean;
  readonly guest?: boolean;
  readonly trial?: boolean;
  readonly reason?: string | null;
  readonly message?: string | null;
  readonly usageCapCents?: number | null;
  readonly spentCents?: number | null;
  readonly periodEnd?: string | null;
  readonly canManageCap?: boolean;
  readonly paymentProvider?: "stripe" | "apple" | null;
  readonly hasAppleSubscription?: boolean;
  readonly hasExtendedUsageBilling?: boolean;
};

export type UsageLimitIncrement = {
  readonly label: string;
  readonly addCents: number;
  readonly nextCapCents: number;
};

export type UsagePackOffer = (typeof USAGE_PACK_OFFERS)[number];

type UsageLimitCopy = {
  readonly title: string;
  readonly detail: string;
};

export type UsageLimitPrompt = UsageLimitCopy &
  (
    | {
        readonly kind: "upgrade";
        readonly actionLabel: string;
      }
    | {
        readonly kind: "raise-cap";
        readonly settingsHref: string;
        readonly increments: readonly UsageLimitIncrement[];
        readonly packs: readonly UsagePackOffer[];
        readonly packRail: "apple" | "stripe";
      }
    | {
        readonly kind: "apple-packs";
        readonly packs: readonly UsagePackOffer[];
      }
    | {
        readonly kind: "stripe-packs";
        readonly packs: readonly UsagePackOffer[];
        readonly offerExtendedUsage: boolean;
        readonly actionLabel?: string;
      }
    | {
        readonly kind: "extended-usage";
        readonly actionLabel: string;
      }
  );

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function nextUsageCapCents(
  currentCapCents: number,
  addCents: number,
): number | null {
  if (!Number.isFinite(currentCapCents) || currentCapCents < 0) return null;
  if (!Number.isFinite(addCents) || addCents <= 0) return null;
  const next = Math.floor(currentCapCents) + Math.floor(addCents);
  if (next > USAGE_CAP_CEILING_CENTS) return null;
  return next;
}

function money(cents: number): string {
  const rounded = Math.max(0, Math.round(cents));
  const dollars = Math.floor(rounded / 100);
  const remainder = rounded % 100;
  if (remainder === 0) return `$${dollars}`;
  return `$${dollars}.${String(remainder).padStart(2, "0")}`;
}

function resetLabel(periodEnd: string | null | undefined): string | null {
  if (!periodEnd) return null;
  const date = new Date(periodEnd);
  if (Number.isNaN(date.getTime())) return null;
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

function spendSentence(status: UsageLimitStatus): string | null {
  if (status.usageCapCents == null || !(status.usageCapCents > 0)) return null;
  const spent = Math.max(0, status.spentCents ?? 0);
  const reset = resetLabel(status.periodEnd);
  const figures = `${money(spent)} of ${money(status.usageCapCents)} this period.`;
  return reset ? `${figures} Resets ${reset}.` : figures;
}

function settingsHref(platform: UsageLimitPlatform): string {
  return platform === "web" ? "/settings/usage" : "/settings/billing";
}

function capIncrements(currentCapCents: number): UsageLimitIncrement[] {
  const increments: UsageLimitIncrement[] = [];
  for (const addCents of USAGE_CAP_ADD_CENTS) {
    const nextCapCents = nextUsageCapCents(currentCapCents, addCents);
    if (nextCapCents == null) continue;
    increments.push({
      addCents,
      label: `Add ${money(addCents)}`,
      nextCapCents,
    });
  }
  return increments;
}

function packRail(platform: UsageLimitPlatform): "apple" | "stripe" {
  return platform === "ios" ? "apple" : "stripe";
}

export function usageLimitPrompt(
  status: UsageLimitStatus | null | undefined,
  platform: UsageLimitPlatform,
): UsageLimitPrompt | null {
  if (!status || status.enabled === false || status.exempt || status.allowed !== false) {
    return null;
  }

  const spent = spendSentence(status);

  if (status.reason === "trial_cap_reached") {
    const reset = resetLabel(status.periodEnd);
    return {
      kind: "upgrade",
      title: "You’ve used this month’s included usage.",
      detail: reset
        ? `Upgrade for a higher limit. Resets ${reset}.`
        : "Upgrade for a higher limit.",
      actionLabel: "Upgrade",
    };
  }

  if (status.reason !== "cap_reached") return null;

  const title = "You’ve reached your usage spend cap.";
  const apple =
    status.paymentProvider === "apple" || status.hasAppleSubscription === true;
  const rail = packRail(platform);
  const packs = USAGE_PACK_OFFERS;

  if (status.canManageCap) {
    const increments =
      typeof status.usageCapCents === "number"
        ? capIncrements(status.usageCapCents)
        : [];
    return {
      kind: "raise-cap",
      title,
      detail: spent
        ? `${spent} Buy a credit pack, or raise the cap so more usage bills to your card.`
        : "Buy a credit pack, or raise the cap so more usage bills to your card.",
      settingsHref: settingsHref(platform),
      increments,
      packs,
      packRail: rail,
    };
  }

  if (platform === "ios") {
    return {
      kind: "apple-packs",
      title: "You’ve used your included usage.",
      detail: spent
        ? `${spent} Buy an App Store credit pack to keep chatting.`
        : "Buy an App Store credit pack to keep chatting.",
      packs,
    };
  }

  const offerExtendedUsage = apple && !status.hasExtendedUsageBilling;
  return {
    kind: "stripe-packs",
    title: "You’ve used your included usage.",
    detail: spent
      ? offerExtendedUsage
        ? `${spent} Buy a credit pack, or turn on automatic usage billing.`
        : `${spent} Buy a credit pack to keep chatting.`
      : offerExtendedUsage
        ? "Buy a credit pack, or turn on automatic usage billing."
        : "Buy a credit pack to keep chatting.",
    packs,
    offerExtendedUsage,
    actionLabel: offerExtendedUsage
      ? "Enable automatic usage billing"
      : undefined,
  };
}
