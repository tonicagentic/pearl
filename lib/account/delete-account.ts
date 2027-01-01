import { deleteTokenCacheEntry, revokeToken } from "@vercel/connect";
import { eq, inArray, sql } from "drizzle-orm";

import { revokeAppleTokensForUser } from "@/lib/auth/apple-tokens";
import { getBillingAccount } from "@/lib/billing/accounts";
import { getStripe } from "@/lib/billing/stripe";
import { deletePrivateBlobs } from "@/lib/blob/private";
import { deleteLegacyMemory } from "@/lib/memory/profile-document";
import {
  CONNECTION_IDS,
  connectionSubjectForUser,
  googleWorkspaceConfiguration,
  legacyConnectionConfiguration,
} from "@/lib/connections/catalog";
import { db } from "@/lib/db/client";
import { runClaimedEmail } from "@/lib/db/email-delivery";
import {
  agentAttachment,
  agentFile,
  chat,
  plaidItemIndex,
  projectArtifact,
  user,
} from "@/lib/db/schema";
import { decryptSecret } from "@/lib/finance/crypto";
import { listGoogleAccounts } from "@/lib/google/accounts";
import {
  connectionSubjectForGoogleAccount,
  connectionSubjectForMailbox,
} from "@/lib/mail/subjects";
import { sendTemplateEmail } from "@/lib/email/resend";
import {
  financeAccounts,
  financeAgentCategoryMemory,
  financeAgentInsights,
  financeAppointments,
  financeAssetInterests,
  financeAssets,
  financeBankRules,
  financeBillSuggestions,
  financeBills,
  financeBudgetLines,
  financeBudgets,
  financeCategories,
  financeCategoryGroups,
  financeContacts,
  financeEntities,
  financeFuturePlans,
  financeHealthPlanBenefits,
  financeHealthPlans,
  financeHomeLines,
  financeHomes,
  financeIncomeSources,
  financeLiabilities,
  financeMerchantKeys,
  financeMerchants,
  financeMoneyGoals,
  financePersonalDocuments,
  financePlaidItems,
  financePrescriptions,
  financeRecurringSeries,
  financeStakes,
  financeTaxActivities,
  financeTaxBusinessExpenses,
  financeTaxCapitalGains,
  financeTaxDocumentLines,
  financeTaxDocuments,
  financeTaxEvents,
  financeTaxProfiles,
  financeTaxYearParams,
  financeTaxYearProfiles,
  financeTransactions,
  financeTripDayItems,
  financeTripLegs,
  financeTripLines,
  financeTripNightStays,
  financeTripOptions,
  financeTrips,
  financeVehicleLines,
  financeVehicles,
  financeVisionSupplies,
  withUserDb,
} from "@/lib/finance/db";
import { getPlaidClient, plaidConfigured } from "@/lib/finance/plaid";
import { deletePlaidItemIndex } from "@/lib/finance/plaid-item-index";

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
 * Revoke Plaid items, remove all `finance.*` rows for the user (they have no FK
 * to `public.user`), and return any tax document blob URLs for Blob GC.
 */
async function deleteFinanceDataForUser(userId: string): Promise<string[]> {
  if (!process.env.FINANCE_DATABASE_URL?.trim()) {
    throw new Error("Finance database is unavailable; account deletion aborted.");
  }

  const taxBlobUrls: string[] = [];
  const plaidItemIds: string[] = [];

  await withUserDb(userId, async (tx) => {
    const items = await tx
      .select({
        itemId: financePlaidItems.itemId,
        accessTokenEnc: financePlaidItems.accessTokenEnc,
      })
      .from(financePlaidItems)
      .where(eq(financePlaidItems.userId, userId));

    if (plaidConfigured()) {
      const client = getPlaidClient();
      for (const item of items) {
        plaidItemIds.push(item.itemId);
        try {
          await client.item.remove({
            access_token: decryptSecret(item.accessTokenEnc),
          });
        } catch {
          // Best-effort: Plaid outage must not block account deletion.
        }
      }
    } else {
      for (const item of items) {
        plaidItemIds.push(item.itemId);
      }
    }

    const taxDocs = await tx
      .select({ blobUrl: financeTaxDocuments.blobUrl })
      .from(financeTaxDocuments)
      .where(eq(financeTaxDocuments.userId, userId));
    for (const doc of taxDocs) {
      if (doc.blobUrl) taxBlobUrls.push(doc.blobUrl);
    }

    // Delete in FK-safe child -> parent order across all finance.* tables.
    const orderedTables = [
      financeTransactions,
      financeBudgetLines,
      financeBudgets,
      financeTaxDocumentLines,
      financeTaxDocuments,
      financeTaxBusinessExpenses,
      financeTaxActivities,
      financeTaxEvents,
      financeTaxCapitalGains,
      financeTaxYearProfiles,
      financeTaxYearParams,
      financeTaxProfiles,
      financePersonalDocuments,
      financeTripOptions,
      financeTripLines,
      financeTripLegs,
      financeTripNightStays,
      financeTripDayItems,
      financeTrips,
      financeVehicleLines,
      financeHomeLines,
      financeAssetInterests,
      financeAssets,
      financeLiabilities,
      financeAppointments,
      financePrescriptions,
      financeRecurringSeries,
      financeVisionSupplies,
      financeHealthPlanBenefits,
      financeHealthPlans,
      financeBillSuggestions,
      financeBills,
      financeMoneyGoals,
      financeBankRules,
      financeMerchantKeys,
      financeMerchants,
      financeContacts,
      financeAccounts,
      financePlaidItems,
      financeHomes,
      financeVehicles,
      financeIncomeSources,
      financeFuturePlans,
      financeAgentCategoryMemory,
      financeAgentInsights,
      financeCategories,
      financeCategoryGroups,
      financeStakes,
      financeEntities,
    ] as const;

    for (const table of orderedTables) {
      await tx.delete(table).where(eq(table.userId, userId));
    }
  });

  for (const itemId of plaidItemIds) {
    try {
      await deletePlaidItemIndex(itemId);
    } catch {
      // Best-effort cleanup; user row delete also removes index below.
    }
  }
  await db.delete(plaidItemIndex).where(eq(plaidItemIndex.userId, userId));

  return taxBlobUrls;
}

/** Collect all user-owned Vercel Blob URLs/pathnames before cascading DB delete. */
async function collectUserBlobTargets(userId: string): Promise<string[]> {
  const targets: string[] = [];

  const [attachments, artifacts, userChats, catalogObjects] = await Promise.all([
    db
      .select({ blobUrl: agentAttachment.blobUrl })
      .from(agentAttachment)
      .where(eq(agentAttachment.userId, userId)),
    db
      .select({ pathname: projectArtifact.pathname })
      .from(projectArtifact)
      .where(eq(projectArtifact.userId, userId)),
    db
      .select({ id: chat.id })
      .from(chat)
      .where(eq(chat.userId, userId)),
    // Include immutable revisions, retired revisions and interrupted uploads.
    // The catalog's retirement trigger and cron handle races with this query.
    db.execute<{ pathname: string }>(sql`
      SELECT object_path AS pathname FROM desktop_artifact_object WHERE user_id = ${userId}
      UNION
      SELECT pathname FROM desktop_artifact WHERE user_id = ${userId}`),
  ]);

  for (const row of attachments) {
    if (row.blobUrl) targets.push(row.blobUrl);
  }
  for (const row of artifacts) {
    if (row.pathname) targets.push(row.pathname);
  }
  for (const row of catalogObjects.rows) targets.push(row.pathname);

  const chatIds = userChats.map((c) => c.id);
  if (chatIds.length > 0) {
    const files = await db
      .select({ blobPathname: agentFile.blobPathname })
      .from(agentFile)
      .where(inArray(agentFile.chatId, chatIds));
    for (const file of files) {
      if (file.blobPathname) targets.push(file.blobPathname);
    }
  }

  return targets;
}

/**
 * Cancel active Stripe subscriptions, revoke Plaid items and wipe `finance.*`
 * tables, delete user-owned Vercel Blobs, revoke Connect grants and Sign in
 * with Apple tokens, then delete the better-auth user row. Cascades clear
 * chats, issues, projects, skills, billing rows, and related data.
 */
export async function deleteUserAccount(userId: string): Promise<void> {
  const subject = connectionSubjectForUser(userId);
  const googleAccounts = await listGoogleAccounts(userId).catch(() => []);
  const [deletingUser] = await db
    .select({ email: user.email, name: user.name })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  const deletingBilling = await getBillingAccount(userId);

  try {
    await cancelStripeSubscriptionsForUser(userId);
  } catch (error) {
    console.error("[account] Stripe subscription cleanup error", error);
  }

  // Finance tables intentionally have no FK to public.user. If this cleanup
  // fails, abort before deleting the main user or the ledger rows become
  // ownerless and production verification can no longer prove isolation.
  const financeBlobUrls = await deleteFinanceDataForUser(userId);

  let mainBlobTargets: string[] = [];
  try {
    mainBlobTargets = await collectUserBlobTargets(userId);
  } catch (error) {
    console.error("[account] blob target collection error", error);
  }

  try {
    await deletePrivateBlobs([...mainBlobTargets, ...financeBlobUrls]);
  } catch (error) {
    console.error("[account] blob deletion error", error);
  }

  try {
    await revokeAppleTokensForUser(userId);
  } catch {
    // Best-effort: Apple outage must not block deletion.
  }

  for (const id of CONNECTION_IDS) {
    const config = legacyConnectionConfiguration(id);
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

  const workspace = googleWorkspaceConfiguration();
  for (const account of googleAccounts) {
    if (workspace.connector) {
      const workspaceSubject = connectionSubjectForGoogleAccount(
        account.workspaceSubjectId,
      );
      try {
        await revokeToken(workspace.connector, {
          subject: workspaceSubject,
        });
        deleteTokenCacheEntry(workspace.connector, {
          subject: workspaceSubject,
        });
      } catch {
        // Best-effort cleanup.
      }
    }
    const gmail = legacyConnectionConfiguration("gmail");
    if (gmail.connector) {
      const gmailSubject = connectionSubjectForMailbox(
        userId,
        account.subjectId,
      );
      try {
        await revokeToken(gmail.connector, { subject: gmailSubject });
        deleteTokenCacheEntry(gmail.connector, { subject: gmailSubject });
      } catch {
        // Best-effort cleanup.
      }
    }
  }

  // The old store uses separate Blob credentials. Don't report a complete
  // deletion if the copy outside the Postgres cascade could not be removed.
  await deleteLegacyMemory(userId);
  await db.delete(user).where(eq(user.id, userId));

  if (
    deletingUser?.email &&
    process.env.RESEND_API_KEY?.trim() &&
    !deletingUser.email.endsWith("@anonymous.pearl.local")
  ) {
    try {
      await runClaimedEmail({
        eventKey: `account-deleted:${userId}`,
        template: "account.deleted",
        userId,
        send: (idempotencyKey) =>
          sendTemplateEmail({
            to: deletingUser.email,
            template: "account.deleted",
            variables: {
              name: deletingUser.name,
              supportUrl: "https://pearl.diy/about",
            },
            idempotencyKey,
          }),
      });
      if (
        deletingBilling?.paymentProvider === "apple" &&
        ["active", "trialing"].includes(deletingBilling.status)
      ) {
        await runClaimedEmail({
          eventKey: `account-deleted:${userId}`,
          template: "billing.apple-cancel-reminder",
          userId,
          send: (idempotencyKey) =>
            sendTemplateEmail({
              to: deletingUser.email,
              template: "billing.apple-cancel-reminder",
              variables: {
                name: deletingUser.name,
                subscriptionsUrl:
                  "https://apps.apple.com/account/subscriptions",
              },
              idempotencyKey,
            }),
        });
      }
    } catch (error) {
      // Deletion has already completed; a delivery outage must not recreate or
      // retain the account.
      console.error("[account] deletion confirmation email failed", error);
    }
  }
}
