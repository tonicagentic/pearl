import { and, eq } from "drizzle-orm";

import { db } from "@/lib/db/client";
import {
  feedActionCard,
  type FeedActionCard,
  type FeedActionSource,
} from "@/lib/db/schema";

export type FeedActionCardInput = {
  readonly source: FeedActionSource;
  readonly title: string;
  readonly summary?: string | null;
  readonly ctaLabel: string;
  readonly prompt: string;
  readonly payloadJson?: Record<string, unknown>;
  readonly scheduledFor?: Date | null;
  readonly expiresAt?: Date | null;
  readonly chatId?: string | null;
  readonly dedupeKey: string;
};

/**
 * Upsert by (userId, dedupeKey). Re-activates dismissed/done cards when the
 * signal is still relevant so the Feed stays current without duplicates.
 *
 * Kept separate from the Feed sync module so agent hooks can write a card
 * without loading finance code that depends on Next's cache runtime.
 */
export async function upsertActionCard(
  userId: string,
  input: FeedActionCardInput,
): Promise<FeedActionCard> {
  const now = new Date();
  const [existing] = await db
    .select()
    .from(feedActionCard)
    .where(
      and(
        eq(feedActionCard.userId, userId),
        eq(feedActionCard.dedupeKey, input.dedupeKey),
      ),
    )
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(feedActionCard)
      .set({
        source: input.source,
        title: input.title,
        summary: input.summary ?? null,
        ctaLabel: input.ctaLabel,
        prompt: input.prompt,
        payloadJson: input.payloadJson ?? {},
        scheduledFor: input.scheduledFor ?? null,
        expiresAt: input.expiresAt ?? null,
        chatId: input.chatId ?? existing.chatId,
        status:
          existing.status === "dismissed" || existing.status === "done"
            ? "pending"
            : existing.status,
        updatedAt: now,
      })
      .where(eq(feedActionCard.id, existing.id))
      .returning();
    return updated!;
  }

  const [created] = await db
    .insert(feedActionCard)
    .values({
      userId,
      source: input.source,
      title: input.title,
      summary: input.summary ?? null,
      ctaLabel: input.ctaLabel,
      prompt: input.prompt,
      payloadJson: input.payloadJson ?? {},
      scheduledFor: input.scheduledFor ?? null,
      expiresAt: input.expiresAt ?? null,
      chatId: input.chatId ?? null,
      dedupeKey: input.dedupeKey,
      status: "pending",
    })
    .returning();
  return created!;
}
