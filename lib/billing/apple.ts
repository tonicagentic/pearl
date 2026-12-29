import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  Environment,
  NotificationTypeV2,
  SignedDataVerifier,
  Type,
  type JWSTransactionDecodedPayload,
  type ResponseBodyV2DecodedPayload,
} from "@apple/app-store-server-library";
import { and, eq, sql } from "drizzle-orm";

import {
  INCLUDED_USAGE_CENTS,
  canUseAppleSandbox,
  canVerifyAppleSandbox,
  getAppleAppAppleId,
  getAppleIapBundleId,
  getAppleIapSubscriptionId,
  getAppleUsagePackCredits,
} from "@/lib/billing/config";
import {
  findBillingAccountByAppleOriginal,
  getBillingAccount,
  getUserBillingFlags,
  hasActivePlan,
  upsertBillingAccount,
} from "@/lib/billing/accounts";
import { db } from "@/lib/db/client";
import { appleIapTransaction, billingAccount } from "@/lib/db/schema";
import { sendUserAlert } from "@/lib/email/alerts";

let rootCerts: Buffer[] | null = null;

function loadAppleRootCertificates(): Buffer[] {
  if (rootCerts) return rootCerts;
  const dir = join(process.cwd(), "lib/billing/certs");
  rootCerts = [
    readFileSync(join(dir, "AppleIncRootCertificate.cer")),
    readFileSync(join(dir, "AppleRootCA-G2.cer")),
    readFileSync(join(dir, "AppleRootCA-G3.cer")),
  ];
  return rootCerts;
}

async function createVerifier(
  environment: Environment,
): Promise<SignedDataVerifier> {
  const bundleId = getAppleIapBundleId();
  // Apple's verifier requires the numeric app id for Production only.
  // Sandbox transactions are checked against the bundle id.
  const appAppleId =
    environment === Environment.PRODUCTION
      ? (getAppleAppAppleId() ?? undefined)
      : undefined;
  if (environment === Environment.PRODUCTION && appAppleId == null) {
    throw new Error(
      "APPLE_APP_APPLE_ID is required to verify Production App Store transactions.",
    );
  }
  return new SignedDataVerifier(
    loadAppleRootCertificates(),
    true,
    environment,
    bundleId,
    appAppleId,
  );
}

function unsignedJwsPayload(jws: string): Record<string, unknown> | null {
  const payload = jws.split(".")[1];
  if (!payload) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Prefer the environment named in the JWS, then the other signed environment. */
function verifierEnvironments(jws: string): Environment[] {
  const allowSandbox = canVerifyAppleSandbox();
  const payload = unsignedJwsPayload(jws);
  const data =
    payload?.data && typeof payload.data === "object"
      ? (payload.data as Record<string, unknown>)
      : null;
  const raw =
    (typeof payload?.environment === "string" ? payload.environment : null) ??
    (typeof data?.environment === "string" ? data.environment : null);
  const hinted =
    raw === Environment.SANDBOX
      ? Environment.SANDBOX
      : raw === Environment.PRODUCTION
        ? Environment.PRODUCTION
        : null;
  const allowed = allowSandbox
    ? [Environment.PRODUCTION, Environment.SANDBOX]
    : [Environment.PRODUCTION];
  return hinted && allowed.includes(hinted)
    ? [hinted, ...allowed.filter((environment) => environment !== hinted)]
    : allowed;
}

/**
 * Verify a StoreKit 2 JWS from a device, the App Store Server API, or a
 * server notification. Sandbox and Production are both signed by Apple.
 * Xcode StoreKit Testing tokens are not accepted.
 */
export async function verifyAppleTransactionJws(
  signedTransaction: string,
): Promise<JWSTransactionDecodedPayload> {
  let lastError: unknown;
  for (const environment of verifierEnvironments(signedTransaction)) {
    try {
      if (
        environment === Environment.PRODUCTION &&
        getAppleAppAppleId() == null
      ) {
        continue;
      }
      const verifier = await createVerifier(environment);
      return await verifier.verifyAndDecodeTransaction(signedTransaction);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Could not verify Apple transaction.");
}

export async function verifyAppleNotificationPayload(
  signedPayload: string,
): Promise<ResponseBodyV2DecodedPayload> {
  let lastError: unknown;
  for (const environment of verifierEnvironments(signedPayload)) {
    try {
      if (
        environment === Environment.PRODUCTION &&
        getAppleAppAppleId() == null
      ) {
        continue;
      }
      const verifier = await createVerifier(environment);
      return await verifier.verifyAndDecodeNotification(signedPayload);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Could not verify Apple notification.");
}

function msToDate(ms: number | undefined): Date | null {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return null;
  return new Date(ms);
}

function isSubscriptionProduct(productId: string): boolean {
  return productId === getAppleIapSubscriptionId();
}

function creditCentsForProduct(productId: string): number | null {
  const packs = getAppleUsagePackCredits();
  return packs[productId] ?? null;
}

async function recordAppleTransaction(input: {
  readonly transactionId: string;
  readonly userId: string;
  readonly productId: string;
  readonly kind: "subscription" | "consumable";
  readonly creditCents: number;
}): Promise<boolean> {
  const inserted = await db
    .insert(appleIapTransaction)
    .values({
      transactionId: input.transactionId,
      userId: input.userId,
      productId: input.productId,
      kind: input.kind,
      creditCents: input.creditCents,
    })
    .onConflictDoNothing()
    .returning({ transactionId: appleIapTransaction.transactionId });
  return inserted.length > 0;
}

/**
 * Apply a verified subscription transaction to the user's billing account.
 */
export async function applyAppleSubscription(input: {
  readonly userId: string;
  readonly transaction: JWSTransactionDecodedPayload;
}): Promise<{ readonly status: string }> {
  const { userId, transaction } = input;
  const productId = transaction.productId;
  const originalTransactionId = transaction.originalTransactionId;
  const transactionId = transaction.transactionId;
  if (!productId || !originalTransactionId || !transactionId) {
    throw new Error("Apple subscription transaction is incomplete.");
  }
  if (!isSubscriptionProduct(productId)) {
    throw new Error(`Unknown Apple subscription product: ${productId}`);
  }
  const sandbox = transaction.environment === Environment.SANDBOX;
  if (sandbox && !canUseAppleSandbox(userId)) {
    throw new Error("TestFlight purchases are not enabled for this Pearl account.");
  }

  const flags = await getUserBillingFlags(userId);
  if (!flags || flags.exempt) {
    throw new Error("This account cannot be billed via Apple IAP.");
  }

  const existingByOriginal =
    await findBillingAccountByAppleOriginal(originalTransactionId);
  if (existingByOriginal && existingByOriginal.userId !== userId) {
    throw new Error("This Apple subscription is linked to another account.");
  }

  const revoked = transaction.revocationDate != null;
  const expires = msToDate(transaction.expiresDate);
  const existing = await getBillingAccount(userId);
  const wasSandbox = existing?.appleEnvironment === Environment.SANDBOX;
  if (sandbox && existing && !wasSandbox) {
    throw new Error("A TestFlight subscription cannot replace a live billing account.");
  }
  if (sandbox && !expires) {
    throw new Error("TestFlight subscription is missing its expiration date.");
  }
  if (sandbox && existing?.periodEnd && expires && expires < existing.periodEnd) {
    return { status: existing.status };
  }
  const switchingToLive = wasSandbox && !sandbox;
  const now = new Date();
  const active =
    !revoked && (expires == null || expires.getTime() > now.getTime());
  const status = active ? "active" : "expired";

  if (transactionId) {
    await recordAppleTransaction({
      transactionId,
      userId,
      productId,
      kind: "subscription",
      creditCents: 0,
    });
  }

  await upsertBillingAccount({
    userId,
    stripeCustomerId: existing?.stripeCustomerId ?? null,
    stripeSubscriptionId: existing?.stripeSubscriptionId ?? null,
    status,
    periodStart: msToDate(transaction.purchaseDate) ?? existing?.periodStart,
    periodEnd: expires ?? existing?.periodEnd,
    metronomeCustomerId: existing?.metronomeCustomerId ?? null,
    usageCapCents: switchingToLive ? INCLUDED_USAGE_CENTS : existing?.usageCapCents ?? INCLUDED_USAGE_CENTS,
    paymentProvider: "apple",
    appleOriginalTransactionId: originalTransactionId,
    appleProductId: productId,
    appleEnvironment:
      typeof transaction.environment === "string"
        ? String(transaction.environment)
        : null,
    prepaidCreditCents: switchingToLive ? 0 : undefined,
  });

  return { status };
}

/**
 * Apply a verified consumable usage pack to prepaid credits.
 */
export async function applyAppleConsumable(input: {
  readonly userId: string;
  readonly transaction: JWSTransactionDecodedPayload;
}): Promise<{ readonly creditCents: number; readonly prepaidCreditCents: number }> {
  const { userId, transaction } = input;
  const productId = transaction.productId;
  const transactionId = transaction.transactionId;
  if (!productId || !transactionId) {
    throw new Error("Apple consumable transaction is incomplete.");
  }

  if (
    transaction.environment === Environment.SANDBOX &&
    !canUseAppleSandbox(userId)
  ) {
    throw new Error("TestFlight purchases are not enabled for this Pearl account.");
  }

  if (transaction.revocationDate != null) {
    throw new Error("This Apple purchase has been revoked.");
  }

  const creditCents = creditCentsForProduct(productId);
  if (creditCents == null) {
    throw new Error(`Unknown Apple usage pack: ${productId}`);
  }

  const flags = await getUserBillingFlags(userId);
  if (!flags || flags.exempt) {
    throw new Error("This account cannot redeem Apple usage packs.");
  }

  const account = await getBillingAccount(userId);
  if (!account || !hasActivePlan(account)) {
    throw new Error("An active paid plan is required before buying usage credits.");
  }
  const accountSandbox = account.appleEnvironment === Environment.SANDBOX;
  const transactionSandbox = transaction.environment === Environment.SANDBOX;
  if (account.appleEnvironment) {
    if (accountSandbox !== transactionSandbox) {
      throw new Error("Usage packs must match the subscription’s App Store environment.");
    }
  } else if (transactionSandbox) {
    throw new Error("Usage packs must match the subscription’s App Store environment.");
  }

  const inserted = await recordAppleTransaction({
    transactionId,
    userId,
    productId,
    kind: "consumable",
    creditCents,
  });
  if (!inserted) {
    return {
      creditCents: 0,
      prepaidCreditCents: account.prepaidCreditCents,
    };
  }

  const [updated] = await db
    .update(billingAccount)
    .set({
      prepaidCreditCents: sql`${billingAccount.prepaidCreditCents} + ${creditCents}`,
      updatedAt: new Date(),
    })
    .where(and(
      eq(billingAccount.userId, userId),
      sql`${billingAccount.appleEnvironment} IS NOT DISTINCT FROM ${account.appleEnvironment}`,
    ))
    .returning({ prepaidCreditCents: billingAccount.prepaidCreditCents });

  if (!updated) throw new Error("The subscription changed during purchase.");
  return {
    creditCents,
    prepaidCreditCents: updated.prepaidCreditCents,
  };
}

export async function applyVerifiedAppleTransaction(input: {
  readonly userId: string;
  readonly signedTransaction: string;
}): Promise<{
  readonly kind: "subscription" | "consumable";
  readonly status?: string;
  readonly creditCents?: number;
  readonly prepaidCreditCents?: number;
}> {
  const transaction = await verifyAppleTransactionJws(input.signedTransaction);
  const productId = transaction.productId;
  if (!productId) {
    throw new Error("Apple transaction missing productId.");
  }

  if (
    transaction.type === Type.AUTO_RENEWABLE_SUBSCRIPTION ||
    isSubscriptionProduct(productId)
  ) {
    const result = await applyAppleSubscription({
      userId: input.userId,
      transaction,
    });
    return { kind: "subscription", status: result.status };
  }

  if (
    transaction.type === Type.CONSUMABLE ||
    creditCentsForProduct(productId) != null
  ) {
    const result = await applyAppleConsumable({
      userId: input.userId,
      transaction,
    });
    return {
      kind: "consumable",
      creditCents: result.creditCents,
      prepaidCreditCents: result.prepaidCreditCents,
    };
  }

  throw new Error(`Unsupported Apple product: ${productId}`);
}

/**
 * Handle App Store Server Notifications V2.
 */
export async function handleAppleNotification(
  signedPayload: string,
): Promise<void> {
  const notification = await verifyAppleNotificationPayload(signedPayload);
  if (notification.notificationType === NotificationTypeV2.TEST) {
    return;
  }

  const signedTransactionInfo = notification.data?.signedTransactionInfo;
  if (!signedTransactionInfo) {
    return;
  }

  const transaction = await verifyAppleTransactionJws(signedTransactionInfo);
  const originalTransactionId = transaction.originalTransactionId;
  const productId = transaction.productId;
  if (!originalTransactionId || !productId) {
    return;
  }

  const creditPack = creditCentsForProduct(productId);
  if (
    notification.notificationType === NotificationTypeV2.REFUND &&
    creditPack != null &&
    transaction.transactionId
  ) {
    const [row] = await db
      .select()
      .from(appleIapTransaction)
      .where(
        and(
          eq(appleIapTransaction.transactionId, transaction.transactionId),
          eq(appleIapTransaction.kind, "consumable"),
        ),
      )
      .limit(1);
    if (row) {
      await db
        .update(billingAccount)
        .set({
          prepaidCreditCents: sql`greatest(0, ${billingAccount.prepaidCreditCents} - ${row.creditCents})`,
          updatedAt: new Date(),
        })
        .where(eq(billingAccount.userId, row.userId));
    }
    return;
  }

  const account = await findBillingAccountByAppleOriginal(originalTransactionId);
  if (!account) {
    console.warn(
      "[billing/apple] notification for unknown originalTransactionId",
      originalTransactionId,
    );
    return;
  }

  // Ignore sandbox notifications after tester removal, a newer renewal or
  // a move to real billing. The signed transaction determines the environment.
  const sandbox = transaction.environment === Environment.SANDBOX;
  if (sandbox !== (account.appleEnvironment === Environment.SANDBOX)) return;
  if (sandbox && (!canUseAppleSandbox(account.userId) ||
      (transaction.expiresDate ?? 0) < (account.periodEnd?.getTime() ?? 0))) return;

  const type = notification.notificationType;
  const alertEventId =
    notification.notificationUUID ||
    transaction.transactionId ||
    `${originalTransactionId}:${String(type)}`;

  if (
    type === NotificationTypeV2.EXPIRED ||
    type === NotificationTypeV2.REVOKE ||
    type === NotificationTypeV2.GRACE_PERIOD_EXPIRED ||
    transaction.revocationDate != null
  ) {
    await upsertBillingAccount({
      userId: account.userId,
      stripeCustomerId: account.stripeCustomerId,
      stripeSubscriptionId: account.stripeSubscriptionId,
      status: "expired",
      periodStart: account.periodStart,
      periodEnd: msToDate(transaction.expiresDate) ?? account.periodEnd,
      metronomeCustomerId: account.metronomeCustomerId,
      usageCapCents: account.usageCapCents,
      paymentProvider: "apple",
      appleOriginalTransactionId: originalTransactionId,
      appleProductId: productId,
      appleEnvironment: account.appleEnvironment,
      prepaidCreditCents: account.prepaidCreditCents,
    });
    try {
      await sendUserAlert({
        userId: account.userId,
        eventKey: `apple:${alertEventId}:subscription-ended`,
        template: "billing.subscription-ended",
        variables: {
          billingUrl: "https://pearl.diy/settings/billing",
          accessEndsAt: msToDate(transaction.expiresDate)?.toLocaleDateString(
            "en-US",
            { dateStyle: "long" },
          ),
        },
      });
    } catch (error) {
      console.error("[billing/apple] expiration email failed", error);
    }
    return;
  }

  if (
    type === NotificationTypeV2.DID_FAIL_TO_RENEW ||
    type === NotificationTypeV2.DID_CHANGE_RENEWAL_STATUS
  ) {
    // Keep access until expiresDate; mark past_due only when already expired.
    const expires = msToDate(transaction.expiresDate);
    if (expires && expires.getTime() <= Date.now()) {
      await upsertBillingAccount({
        userId: account.userId,
        stripeCustomerId: account.stripeCustomerId,
        stripeSubscriptionId: account.stripeSubscriptionId,
        status: "past_due",
        periodStart: account.periodStart,
        periodEnd: expires,
        metronomeCustomerId: account.metronomeCustomerId,
        usageCapCents: account.usageCapCents,
        paymentProvider: "apple",
        appleOriginalTransactionId: originalTransactionId,
        appleProductId: productId,
        appleEnvironment: account.appleEnvironment,
        prepaidCreditCents: account.prepaidCreditCents,
      });
      try {
        await sendUserAlert({
          userId: account.userId,
          eventKey: `apple:${alertEventId}:payment-failed`,
          template: "billing.payment-failed",
          variables: {
            billingUrl: "https://pearl.diy/settings/billing",
            provider: "Apple",
          },
        });
      } catch (error) {
        console.error("[billing/apple] payment email failed", error);
      }
    }
    return;
  }

  if (type === NotificationTypeV2.REFUND) {
    const credit = creditCentsForProduct(productId);
    if (credit != null && transaction.transactionId) {
      const [row] = await db
        .select()
        .from(appleIapTransaction)
        .where(
          and(
            eq(appleIapTransaction.transactionId, transaction.transactionId),
            eq(appleIapTransaction.kind, "consumable"),
          ),
        )
        .limit(1);
      if (row) {
        await db
          .update(billingAccount)
          .set({
            prepaidCreditCents: sql`greatest(0, ${billingAccount.prepaidCreditCents} - ${row.creditCents})`,
            updatedAt: new Date(),
          })
          .where(eq(billingAccount.userId, account.userId));
      }
    } else if (isSubscriptionProduct(productId)) {
      await upsertBillingAccount({
        userId: account.userId,
        stripeCustomerId: account.stripeCustomerId,
        stripeSubscriptionId: account.stripeSubscriptionId,
        status: "expired",
        periodStart: account.periodStart,
        periodEnd: msToDate(transaction.expiresDate) ?? account.periodEnd,
        metronomeCustomerId: account.metronomeCustomerId,
        usageCapCents: account.usageCapCents,
        paymentProvider: "apple",
        appleOriginalTransactionId: originalTransactionId,
        appleProductId: productId,
        appleEnvironment: account.appleEnvironment,
        prepaidCreditCents: account.prepaidCreditCents,
      });
      try {
        await sendUserAlert({
          userId: account.userId,
          eventKey: `apple:${alertEventId}:subscription-ended`,
          template: "billing.subscription-ended",
          variables: {
            billingUrl: "https://pearl.diy/settings/billing",
            accessEndsAt: msToDate(transaction.expiresDate)?.toLocaleDateString(
              "en-US",
              { dateStyle: "long" },
            ),
          },
        });
      } catch (error) {
        console.error("[billing/apple] refund email failed", error);
      }
    }
    return;
  }

  if (
    type === NotificationTypeV2.SUBSCRIBED ||
    type === NotificationTypeV2.DID_RENEW ||
    type === NotificationTypeV2.OFFER_REDEEMED ||
    type === NotificationTypeV2.RENEWAL_EXTENDED
  ) {
    await applyAppleSubscription({
      userId: account.userId,
      transaction,
    });
  }
}
