import { and, eq, gt, isNull, sql } from "drizzle-orm";

import {
  canUseAppleSandbox,
  DEFAULT_USAGE_CAP_CENTS,
  getTrialCapCents,
  GUEST_MESSAGE_LIMIT,
  spendBlocksNextTurn,
  isBillingExplicitlyOff,
  isBillingProvidersConfigured,
  type BillingBlockReason,
} from "@/lib/billing/config";
import { db } from "@/lib/db/client";
import {
  billingAccount,
  chat,
  chatEvent,
  usageEvent,
  usageReservation,
  user,
  type BillingAccount,
} from "@/lib/db/schema";
import { getSetupStatus } from "@/lib/setup";

export type BillingPaymentProvider = "stripe" | "apple";

export type BillingAccess = {
  readonly enabled: boolean;
  readonly exempt: boolean;
  readonly tier: "disabled" | "exempt" | "guest" | "free" | "paid";
  readonly free: boolean;
  /** @deprecated Compatibility alias for free-tier clients. */
  readonly trial: boolean;
  /** Temporary anonymous guest before sign-up. */
  readonly guest: boolean;
  readonly allowed: boolean;
  readonly reason: BillingBlockReason | null;
  readonly status: string | null;
  readonly usageCapCents: number | null;
  readonly periodStart: Date | null;
  readonly periodEnd: Date | null;
  readonly stripeCustomerId: string | null;
  readonly metronomeCustomerId: string | null;
  readonly paymentProvider: BillingPaymentProvider | null;
  readonly prepaidCreditCents: number;
  readonly hasAppleSubscription: boolean;
  readonly appleSandbox: boolean;
  readonly hasExtendedUsageBilling: boolean;
  readonly spentCents: number;
  readonly reservedCents: number;
  /** Guest turns already started (anonymous users only). */
  readonly guestMessageCount: number;
  readonly guestMessageLimit: number;
};

const ACTIVE_STATUSES = new Set(["active", "trialing"]);

export function hasActivePlan(account: BillingAccount | null): boolean {
  if (!account || !ACTIVE_STATUSES.has(account.status)) return false;
  if (account.appleEnvironment !== "Sandbox") return true;
  // TestFlight renewals are accelerated. Never depend on an expiry notification.
  return account.paymentProvider === "apple" &&
    canUseAppleSandbox(account.userId) &&
    (account.periodEnd?.getTime() ?? 0) > Date.now();
}

/**
 * Billing applies only in production (database) mode, and never when the
 * operator set PEARL_BILLING=off.
 */
export async function isBillingActive(): Promise<boolean> {
  if (isBillingExplicitlyOff()) {
    return false;
  }
  const setup = await getSetupStatus();
  return setup.storageMode === "database" && setup.appReady;
}

export async function getUserBillingFlags(userId: string): Promise<{
  readonly exempt: boolean;
  readonly isAnonymous: boolean;
  readonly email: string;
  readonly name: string;
} | null> {
  const [row] = await db
    .select({
      billingExempt: user.billingExempt,
      isAnonymous: user.isAnonymous,
      email: user.email,
      name: user.name,
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);

  if (!row) {
    return null;
  }

  return {
    exempt: row.billingExempt,
    isAnonymous: row.isAnonymous,
    email: row.email,
    name: row.name,
  };
}

/** Count `turn.started` events across every chat owned by this user. */
type CurrentTurn = { sessionId: string; turnId: string; reservationId: string };

export async function countGuestUserMessages(userId: string, current?: CurrentTurn): Promise<number> {
  const [row] = await db
    .select({
      // The server presence mirror and the client transcript both contain
      // turn.started. Don't count either twice, or count the current send
      // against itself when model.requested checks the allowance again.
      total: sql<number>`count(distinct (${chatEvent.chatId},
        coalesce(${chatEvent.event} #>> '{data,turnId}', ${chatEvent.id})))::int`,
    })
    .from(chatEvent)
    .innerJoin(chat, eq(chatEvent.chatId, chat.id))
    .where(
      and(
        eq(chat.userId, userId),
        sql`${chatEvent.event} ->> 'type' = 'turn.started'`,
        current ? sql`(${chat.eveSession}->>'sessionId' is distinct from ${current.sessionId}
          or ${chatEvent.event} #>> '{data,turnId}' is distinct from ${current.turnId})` : undefined,
      ),
    );
  return Number(row?.total ?? 0);
}

export async function getBillingAccount(userId: string) {
  const [row] = await db
    .select()
    .from(billingAccount)
    .where(eq(billingAccount.userId, userId))
    .limit(1);
  return row ?? null;
}

export async function upsertBillingAccount(input: {
  readonly userId: string;
  readonly stripeCustomerId?: string | null;
  readonly stripeSubscriptionId?: string | null;
  readonly status: string;
  readonly periodStart?: Date | null;
  readonly periodEnd?: Date | null;
  readonly metronomeCustomerId?: string | null;
  readonly usageCapCents?: number;
  readonly paymentProvider?: BillingPaymentProvider;
  readonly appleOriginalTransactionId?: string | null;
  readonly appleProductId?: string | null;
  readonly appleEnvironment?: string | null;
  readonly prepaidCreditCents?: number;
}): Promise<void> {
  const now = new Date();
  await db
    .insert(billingAccount)
    .values({
      userId: input.userId,
      stripeCustomerId: input.stripeCustomerId ?? null,
      stripeSubscriptionId: input.stripeSubscriptionId ?? null,
      status: input.status,
      periodStart: input.periodStart ?? null,
      periodEnd: input.periodEnd ?? null,
      metronomeCustomerId: input.metronomeCustomerId ?? null,
      usageCapCents: input.usageCapCents ?? DEFAULT_USAGE_CAP_CENTS,
      paymentProvider: input.paymentProvider ?? "stripe",
      appleOriginalTransactionId: input.appleOriginalTransactionId ?? null,
      appleProductId: input.appleProductId ?? null,
      appleEnvironment: input.appleEnvironment ?? null,
      prepaidCreditCents: input.prepaidCreditCents ?? 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: billingAccount.userId,
      // A delayed TestFlight renewal must never overwrite a live purchase.
      setWhere: input.appleEnvironment === "Sandbox"
        ? eq(billingAccount.appleEnvironment, "Sandbox")
        : undefined,
      set: {
        ...(input.stripeCustomerId !== undefined
          ? { stripeCustomerId: input.stripeCustomerId }
          : {}),
        ...(input.stripeSubscriptionId !== undefined
          ? { stripeSubscriptionId: input.stripeSubscriptionId }
          : {}),
        status: input.status,
        ...(input.periodStart !== undefined
          ? { periodStart: input.periodStart }
          : {}),
        ...(input.periodEnd !== undefined
          ? { periodEnd: input.periodEnd }
          : {}),
        ...(input.metronomeCustomerId !== undefined
          ? { metronomeCustomerId: input.metronomeCustomerId }
          : {}),
        ...(input.usageCapCents !== undefined
          ? { usageCapCents: input.usageCapCents }
          : {}),
        ...(input.paymentProvider !== undefined
          ? { paymentProvider: input.paymentProvider }
          : {}),
        ...(input.appleOriginalTransactionId !== undefined
          ? { appleOriginalTransactionId: input.appleOriginalTransactionId }
          : {}),
        ...(input.appleProductId !== undefined
          ? { appleProductId: input.appleProductId }
          : {}),
        ...(input.appleEnvironment !== undefined
          ? { appleEnvironment: input.appleEnvironment }
          : {}),
        ...(input.prepaidCreditCents !== undefined
          ? { prepaidCreditCents: input.prepaidCreditCents }
          : {}),
        updatedAt: now,
      },
    });
}

export async function setUsageCapCents(
  userId: string,
  usageCapCents: number,
): Promise<void> {
  if (!Number.isFinite(usageCapCents) || usageCapCents < 0) {
    throw new Error("Usage cap must be a non-negative number of cents.");
  }

  await db
    .update(billingAccount)
    .set({ usageCapCents: Math.floor(usageCapCents), updatedAt: new Date() })
    .where(eq(billingAccount.userId, userId));
}

export async function sumSpentCents(
  userId: string,
  periodStart: Date,
): Promise<number> {
  // Cap checks compare against whole cents. Sum exact micros first, then
  // ceil so sub-cent spend still counts toward the cap.
  const [row] = await db
    .select({
      totalMicros: sql<number>`coalesce(sum(
        case
          when ${usageEvent.costMicros} > 0 then ${usageEvent.costMicros}
          else ${usageEvent.costCents} * 10000
        end
      ), 0)`,
    })
    .from(usageEvent)
    .where(
      and(
        eq(usageEvent.userId, userId),
        eq(usageEvent.periodStart, periodStart),
      ),
    );

  const micros = Number(row?.totalMicros ?? 0);
  if (!Number.isFinite(micros) || micros <= 0) return 0;
  return Math.ceil(micros / 10_000);
}

export async function sumReservedCents(
  userId: string,
  periodStart: Date,
  excludeId?: string,
): Promise<number> {
  const now = new Date();
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(${usageReservation.cents}), 0)`,
    })
    .from(usageReservation)
    .where(
      and(
        eq(usageReservation.userId, userId),
        eq(usageReservation.periodStart, periodStart),
        gt(usageReservation.expiresAt, now),
        excludeId ? sql`${usageReservation.id} <> ${excludeId}` : undefined,
      ),
    );

  return Number(row?.total ?? 0);
}

function calendarMonthPeriod(): { start: Date; end: Date } {
  const now = new Date();
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
  );
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0),
  );
  return { start, end };
}

/**
 * Resolve the billing period for a user. Paying users use the Stripe
 * subscription period; free-pass / ledger-only use the UTC calendar month.
 */
export function resolvePeriod(account: {
  readonly periodStart: Date | null;
  readonly periodEnd: Date | null;
} | null): { start: Date; end: Date } {
  if (account?.periodStart && account.periodEnd) {
    return { start: account.periodStart, end: account.periodEnd };
  }
  return calendarMonthPeriod();
}

function emptyAccess(
  partial: Partial<BillingAccess> &
    Pick<BillingAccess, "enabled" | "allowed">,
): BillingAccess {
  return {
    exempt: false,
    tier: "disabled",
    free: false,
    trial: false,
    guest: false,
    reason: null,
    status: null,
    usageCapCents: null,
    periodStart: null,
    periodEnd: null,
    stripeCustomerId: null,
    metronomeCustomerId: null,
    paymentProvider: null,
    prepaidCreditCents: 0,
    hasAppleSubscription: false,
    appleSandbox: false,
    hasExtendedUsageBilling: false,
    spentCents: 0,
    reservedCents: 0,
    guestMessageCount: 0,
    guestMessageLimit: GUEST_MESSAGE_LIMIT,
    ...partial,
  };
}

/** Effective spend ceiling: base cap + prepaid Apple usage credits. */
export function effectiveUsageCapCents(account: {
  readonly usageCapCents: number;
  readonly prepaidCreditCents: number | null | undefined;
}): number {
  return account.usageCapCents + Math.max(0, account.prepaidCreditCents ?? 0);
}

async function freeTierAccess(userId: string, current?: CurrentTurn): Promise<BillingAccess> {
  const period = calendarMonthPeriod();
  const [spentCents, reservedCents] = await Promise.all([
    sumSpentCents(userId, period.start),
    sumReservedCents(userId, period.start, current?.reservationId),
  ]);
  const usageCapCents = getTrialCapCents();
  if (spendBlocksNextTurn({
    spentCents,
    reservedCents,
    capCents: usageCapCents,
    inTurn: current != null,
  })) {
    return emptyAccess({
      enabled: true,
      tier: "free",
      free: true,
      trial: true,
      allowed: false,
      reason: "trial_cap_reached",
      status: "free",
      usageCapCents,
      periodStart: period.start,
      periodEnd: period.end,
      spentCents,
      reservedCents,
    });
  }
  return emptyAccess({
    enabled: true,
    tier: "free",
    free: true,
    trial: true,
    allowed: true,
    status: "free",
    usageCapCents,
    periodStart: period.start,
    periodEnd: period.end,
    spentCents,
    reservedCents,
  });
}

export async function getBillingAccess(
  userId: string,
  current?: CurrentTurn,
): Promise<BillingAccess> {
  const enabled = await isBillingActive();
  if (!enabled) {
    return emptyAccess({ enabled: false, allowed: true });
  }

  const flags = await getUserBillingFlags(userId);
  if (!flags) {
    return emptyAccess({
      enabled: true,
      allowed: false,
      reason: "unpaid",
    });
  }

  if (flags.exempt) {
    const period = calendarMonthPeriod();
    const spentCents = await sumSpentCents(userId, period.start);
    return emptyAccess({
      enabled: true,
      tier: "exempt",
      exempt: true,
      allowed: true,
      status: "exempt",
      periodStart: period.start,
      periodEnd: period.end,
      spentCents,
    });
  }

  // Anonymous guests: three free turns, then the signup card — never Stripe.
  if (flags.isAnonymous) {
    const guestMessageCount = await countGuestUserMessages(userId, current);
    const allowed = guestMessageCount < GUEST_MESSAGE_LIMIT;
    return emptyAccess({
      enabled: true,
      tier: "guest",
      guest: true,
      allowed,
      reason: allowed ? null : "guest_limit_reached",
      status: "guest",
      guestMessageCount,
      guestMessageLimit: GUEST_MESSAGE_LIMIT,
    });
  }

  const account = await getBillingAccount(userId);
  const paying = hasActivePlan(account);

  // Every non-paying account gets the explicit free tier.
  // Stripe is only for people who subscribe.
  if (!paying) {
    return freeTierAccess(userId, current);
  }

  if (account?.paymentProvider !== "apple" && !isBillingProvidersConfigured()) {
    return emptyAccess({
      enabled: true,
      tier: "paid",
      allowed: false,
      reason: "billing_misconfigured",
    });
  }

  const period = resolvePeriod(account);
  const [spentCents, reservedCents] = account ? await Promise.all([
    sumSpentCents(userId, period.start),
    sumReservedCents(userId, period.start, current?.reservationId),
  ]) : [0, 0];

  if (!account || !paying) {
    const reason: BillingBlockReason =
      account?.status === "past_due" || account?.status === "unpaid"
        ? "payment_failed"
        : "unpaid";
    return emptyAccess({
      enabled: true,
      allowed: false,
      reason,
      status: account?.status ?? null,
      usageCapCents: account
        ? effectiveUsageCapCents(account)
        : DEFAULT_USAGE_CAP_CENTS,
      periodStart: period.start,
      periodEnd: period.end,
      stripeCustomerId: account?.stripeCustomerId ?? null,
      metronomeCustomerId: account?.metronomeCustomerId ?? null,
      paymentProvider:
        account?.paymentProvider === "apple" ? "apple" : account ? "stripe" : null,
      prepaidCreditCents: account?.prepaidCreditCents ?? 0,
      hasAppleSubscription:
        account?.paymentProvider === "apple" &&
        Boolean(account.appleOriginalTransactionId),
      hasExtendedUsageBilling: Boolean(account?.metronomeCustomerId),
      spentCents,
      reservedCents,
    });
  }

  const capCents = effectiveUsageCapCents(account!);
  const paymentProvider =
    account!.paymentProvider === "apple" ? "apple" : "stripe";
  const hasAppleSubscription =
    paymentProvider === "apple" && Boolean(account!.appleOriginalTransactionId);
  const hasExtendedUsageBilling = Boolean(account!.metronomeCustomerId);

  if (spendBlocksNextTurn({
    spentCents,
    reservedCents,
    capCents,
    inTurn: current != null,
  })) {
    return emptyAccess({
      enabled: true,
      tier: "paid",
      allowed: false,
      reason: "cap_reached",
      status: account!.status,
      usageCapCents: capCents,
      periodStart: period.start,
      periodEnd: period.end,
      stripeCustomerId: account!.stripeCustomerId,
      metronomeCustomerId: account!.metronomeCustomerId,
      paymentProvider,
      prepaidCreditCents: account!.prepaidCreditCents,
      hasAppleSubscription,
      appleSandbox: account!.appleEnvironment === "Sandbox",
      hasExtendedUsageBilling,
      spentCents,
      reservedCents,
    });
  }

  return emptyAccess({
    enabled: true,
    tier: "paid",
    allowed: true,
    status: account!.status,
    usageCapCents: capCents,
    periodStart: period.start,
    periodEnd: period.end,
    stripeCustomerId: account!.stripeCustomerId,
    metronomeCustomerId: account!.metronomeCustomerId,
    paymentProvider,
    prepaidCreditCents: account!.prepaidCreditCents,
    hasAppleSubscription,
    appleSandbox: account!.appleEnvironment === "Sandbox",
    hasExtendedUsageBilling,
    spentCents,
    reservedCents,
  });
}

export async function findBillingAccountByStripeCustomer(
  stripeCustomerId: string,
) {
  const [row] = await db
    .select()
    .from(billingAccount)
    .where(eq(billingAccount.stripeCustomerId, stripeCustomerId))
    .limit(1);
  return row ?? null;
}

export async function findBillingAccountByAppleOriginal(
  appleOriginalTransactionId: string,
) {
  const [row] = await db
    .select()
    .from(billingAccount)
    .where(
      eq(billingAccount.appleOriginalTransactionId, appleOriginalTransactionId),
    )
    .limit(1);
  return row ?? null;
}

export async function findBillingAccountBySubscription(
  stripeSubscriptionId: string,
) {
  const [row] = await db
    .select()
    .from(billingAccount)
    .where(eq(billingAccount.stripeSubscriptionId, stripeSubscriptionId))
    .limit(1);
  return row ?? null;
}

export async function listPendingIngestEvents(limit = 100) {
  return db
    .select()
    .from(usageEvent)
    .where(
      and(eq(usageEvent.billable, true), isNull(usageEvent.ingestedAt)),
    )
    .limit(limit);
}

export async function markUsageEventsIngested(
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  const now = new Date();
  for (const id of ids) {
    await db
      .update(usageEvent)
      .set({ ingestedAt: now })
      .where(eq(usageEvent.id, id));
  }
}
