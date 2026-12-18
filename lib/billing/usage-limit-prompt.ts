/**
 * What the chat should show when a signed-in account cannot spend.
 * Billing-off, exempt, and still-allowed accounts get no prompt.
 * Unpaid, failed-payment, and guest stops stay on their existing notices.
 */

export const USAGE_CAP_CEILING_CENTS = 100_000_000;
export const USAGE_CAP_ADD_CENTS = [2_500, 5_000, 10_000] as const;

export type UsageLimitPlatform = "web" | "ios" | "android";

export type UsageLimitStatus = {
  readonly enabled?: boolean;
  readonly allowed?: boolean;
  readonly exempt?: boolean;
  readonly trial?: boolean;
  readonly reason?: string | null;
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
      }
    | { readonly kind: "apple-packs" }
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

  if (status.canManageCap) {
    const increments =
      typeof status.usageCapCents === "number"
        ? capIncrements(status.usageCapCents)
        : [];
    return {
      kind: "raise-cap",
      title,
      detail: spent
        ? `${spent} Raising the cap lets more usage bill to your card.`
        : "Raising the cap lets more usage bill to your card.",
      settingsHref: settingsHref(platform),
      increments,
    };
  }

  if (apple && !status.hasExtendedUsageBilling) {
    if (platform === "ios") {
      return {
        kind: "apple-packs",
        title: "You’ve used your included usage.",
        detail: spent
          ? `${spent} Buy an App Store credit pack to keep chatting.`
          : "Buy an App Store credit pack to keep chatting.",
      };
    }
    return {
      kind: "extended-usage",
      title: "You’ve used your included usage.",
      detail: spent
        ? `${spent} Buy a credit pack in the iOS app, or turn on automatic usage billing.`
        : "Buy a credit pack in the iOS app, or turn on automatic usage billing.",
      actionLabel: "Enable automatic usage billing",
    };
  }

  return null;
}
