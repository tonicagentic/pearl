import { deleteTokenCacheEntry, revokeToken } from "@vercel/connect";
import { eq } from "drizzle-orm";

import { revokeAppleTokensForUser } from "@/lib/auth/apple-tokens";
import { getBillingAccount } from "@/lib/billing/accounts";
import { getStripe } from "@/lib/billing/stripe";
import {
  CONNECTION_IDS,
  connectionConfiguration,
  connectionSubjectForUser,
} from "@/lib/connections/catalog";
import { db } from "@/lib/db/client";
import { user } from "@/lib/db/schema";

const CANCELABLE_STRIPE_STATUSES = new Set([
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "incomplete",
  "paused",
]);

/**
 * Immediately cancel any active Stripe subscriptions for the user so they are
 * never billed again after deleting their Pearl account.
 */
async function cancelStripeSubscriptionsForUser(userId: string): Promise<void> {
  const stripe = getStripe();
  if (!stripe) return;

  const billing = await getBillingAccount(userId);
  if (!billing) return;

  const canceled = new Set<string>();

  if (billing.stripeSubscriptionId) {
    try {
      await stripe.subscriptions.cancel(billing.stripeSubscriptionId);
      canceled.add(billing.stripeSubscriptionId);
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? String((error as { code?: unknown }).code)
          : "";
      if (code !== "resource_missing") {
        console.error(
          "[account] failed to cancel Stripe subscription on delete",
          billing.stripeSubscriptionId,
          error,
        );
      }
    }
  }

  if (billing.stripeCustomerId) {
    try {
      const list = await stripe.subscriptions.list({
        customer: billing.stripeCustomerId,
        status: "all",
        limit: 20,
      });
      for (const sub of list.data) {
        if (
          canceled.has(sub.id) ||
          !CANCELABLE_STRIPE_STATUSES.has(sub.status)
        ) {
          continue;
        }
        try {
          await stripe.subscriptions.cancel(sub.id);
          canceled.add(sub.id);
        } catch (error) {
          console.error(
            "[account] failed to cancel customer Stripe subscription on delete",
            sub.id,
            error,
          );
        }
      }
    } catch (error) {
      console.error(
        "[account] failed to list Stripe subscriptions on delete",
        billing.stripeCustomerId,
        error,
      );
    }
  }
}

/**
 * Cancel active Stripe subscriptions, revoke Connect grants and Sign in with
 * Apple tokens, then delete the better-auth user row. Cascades clear chats,
 * issues, projects, skills, billing rows, and related data.
 */
export async function deleteUserAccount(userId: string): Promise<void> {
  const subject = connectionSubjectForUser(userId);

  try {
    await cancelStripeSubscriptionsForUser(userId);
  } catch (error) {
    console.error("[account] Stripe subscription cleanup error", error);
  }

  try {
    await revokeAppleTokensForUser(userId);
  } catch {
    // Best-effort: Apple outage must not block deletion.
  }

  for (const id of CONNECTION_IDS) {
    const config = connectionConfiguration(id);
    if (!config.connector) {
      continue;
    }
    try {
      await revokeToken(config.connector, { subject });
      deleteTokenCacheEntry(config.connector, { subject });
    } catch {
      // Best-effort: a missing grant or Connect outage must not block deletion.
    }
  }

  await db.delete(user).where(eq(user.id, userId));
}
