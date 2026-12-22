import { eq } from "drizzle-orm";

import { db } from "@/lib/db/client";
import { user, userOnboarding } from "@/lib/db/schema";
import {
  ONBOARDING_VERSION,
  pendingOnboardingState,
  type OnboardingPatch,
  type OnboardingState,
} from "@/lib/onboarding/catalog";

function toOnboardingState(
  row: typeof userOnboarding.$inferSelect,
): OnboardingState {
  return {
    version: row.version,
    status: row.status,
    focusIds: row.focusIds as OnboardingState["focusIds"],
    currentStep: row.currentStep,
    tourCompleted: row.tourCompleted,
    upgradeOutcome: row.upgradeOutcome,
    completedAt: row.completedAt?.toISOString() ?? null,
    skippedAt: row.skippedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getUserOnboarding(
  userId: string,
): Promise<OnboardingState> {
  const [row] = await db
    .select()
    .from(userOnboarding)
    .where(eq(userOnboarding.userId, userId))
    .limit(1);
  return row ? toOnboardingState(row) : pendingOnboardingState();
}

export async function saveUserOnboarding(
  userId: string,
  patch: OnboardingPatch,
): Promise<OnboardingState> {
  const now = new Date();
  const completedAt = patch.status === "completed" ? now : null;
  const skippedAt = patch.status === "skipped" ? now : null;

  const [row] = await db
    .insert(userOnboarding)
    .values({
      userId,
      version: ONBOARDING_VERSION,
      status: patch.status,
      focusIds: [...patch.focusIds],
      currentStep: patch.currentStep,
      tourCompleted: patch.tourCompleted,
      upgradeOutcome: patch.upgradeOutcome,
      completedAt,
      skippedAt,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userOnboarding.userId,
      set: {
        version: ONBOARDING_VERSION,
        status: patch.status,
        focusIds: [...patch.focusIds],
        currentStep: patch.currentStep,
        tourCompleted: patch.tourCompleted,
        upgradeOutcome: patch.upgradeOutcome,
        completedAt,
        skippedAt,
        updatedAt: now,
      },
    })
    .returning();

  if (!row) {
    throw new Error("Could not save onboarding.");
  }
  if (patch.status === "completed") {
    const [account] = await db
      .select({
        email: user.email,
        name: user.name,
        isAnonymous: user.isAnonymous,
      })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (account) {
      const { emitLifecycleEvent } = await import("@/lib/email/lifecycle");
      void emitLifecycleEvent({
        event: "onboarding.completed",
        userId,
        email: account.email,
        name: account.name,
        isAnonymous: account.isAnonymous,
        payload: {
          focus_ids: patch.focusIds.join(","),
          upgrade_outcome: patch.upgradeOutcome,
        },
      }).catch((error) => {
        console.error("[onboarding] failed to emit lifecycle event", error);
      });
    }
  }
  return toOnboardingState(row);
}
