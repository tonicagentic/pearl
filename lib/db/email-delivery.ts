import { and, eq, lt, or } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { emailDelivery } from "@/lib/db/schema";

const STALE_CLAIM_MS = 15 * 60 * 1000;

export async function claimEmailDelivery(options: {
  readonly eventKey: string;
  readonly template: string;
  readonly userId?: string;
}): Promise<string | null> {
  const [inserted] = await db
    .insert(emailDelivery)
    .values({
      eventKey: options.eventKey,
      template: options.template,
      userId: options.userId,
    })
    .onConflictDoNothing({
      target: [emailDelivery.eventKey, emailDelivery.template],
    })
    .returning({ id: emailDelivery.id });

  if (inserted) return inserted.id;

  // A process may die after claiming but before sending. Permit a later retry
  // only for stale, unfinished claims; successful sends remain at-most-once.
  const [reclaimed] = await db
    .update(emailDelivery)
    .set({
      status: "claimed",
      error: null,
      createdAt: new Date(),
    })
    .where(
      and(
        eq(emailDelivery.eventKey, options.eventKey),
        eq(emailDelivery.template, options.template),
        or(
          eq(emailDelivery.status, "failed"),
          and(
            eq(emailDelivery.status, "claimed"),
            lt(emailDelivery.createdAt, new Date(Date.now() - STALE_CLAIM_MS)),
          ),
        ),
      ),
    )
    .returning({ id: emailDelivery.id });

  return reclaimed?.id ?? null;
}

export async function completeEmailDelivery(
  id: string,
  providerMessageId?: string,
): Promise<void> {
  await db
    .update(emailDelivery)
    .set({
      status: "sent",
      providerMessageId,
      error: null,
      sentAt: new Date(),
    })
    .where(eq(emailDelivery.id, id));
}

export async function failEmailDelivery(
  id: string,
  error: unknown,
): Promise<void> {
  await db
    .update(emailDelivery)
    .set({
      status: "failed",
      error:
        error instanceof Error
          ? error.message.slice(0, 1_000)
          : String(error).slice(0, 1_000),
    })
    .where(eq(emailDelivery.id, id));
}

export async function runClaimedEmail<T extends string>(options: {
  readonly eventKey: string;
  readonly template: string;
  readonly userId?: string;
  readonly send: (idempotencyKey: string) => Promise<T>;
}): Promise<T | null> {
  const claimId = await claimEmailDelivery(options);
  if (!claimId) return null;

  try {
    const result = await options.send(claimId);
    await completeEmailDelivery(claimId, result);
    return result;
  } catch (error) {
    await failEmailDelivery(claimId, error);
    throw error;
  }
}
