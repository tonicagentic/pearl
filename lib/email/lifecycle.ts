import {
  claimEmailDelivery,
  completeEmailDelivery,
  failEmailDelivery,
} from "@/lib/db/email-delivery";
import { getResendClient } from "@/lib/email/resend";

type LifecycleEvent = "user.created" | "onboarding.completed";

function isDeliverableUser(options: {
  readonly email: string;
  readonly isAnonymous?: boolean;
}): boolean {
  const email = options.email.trim().toLowerCase();
  return (
    !options.isAnonymous &&
    Boolean(email) &&
    !email.endsWith("@anonymous.pearl.local") &&
    email !== "local@eve.dev"
  );
}

async function ensureLifecycleContact(options: {
  readonly email: string;
  readonly name?: string;
}): Promise<void> {
  const client = getResendClient();
  if (!client) {
    throw new Error("RESEND_API_KEY is required for lifecycle email.");
  }

  const email = options.email.trim().toLowerCase();
  const [firstName, ...lastParts] = options.name?.trim().split(/\s+/) ?? [];
  const existing = await client.contacts.get(email);

  if (existing.data) {
    const { error } = await client.contacts.update({
      email,
      firstName: firstName || null,
      lastName: lastParts.join(" ") || null,
    });
    if (error) throw new Error(error.message);
  } else {
    const topics = [
      process.env.RESEND_ONBOARDING_TOPIC_ID?.trim(),
      process.env.RESEND_PRODUCT_UPDATES_TOPIC_ID?.trim(),
    ]
      .filter((id): id is string => Boolean(id))
      .map((id) => ({ id, subscription: "opt_in" as const }));
    const segments = process.env.RESEND_PRODUCT_UPDATES_SEGMENT_ID?.trim()
      ? [{ id: process.env.RESEND_PRODUCT_UPDATES_SEGMENT_ID.trim() }]
      : undefined;
    const { error } = await client.contacts.create({
      email,
      firstName: firstName || undefined,
      lastName: lastParts.join(" ") || undefined,
      topics,
      segments,
    });
    if (error) throw new Error(error.message);
  }

}

export async function emitLifecycleEvent(options: {
  readonly event: LifecycleEvent;
  readonly userId: string;
  readonly email: string;
  readonly name?: string;
  readonly isAnonymous?: boolean;
  readonly payload?: Record<string, unknown>;
}): Promise<boolean> {
  if (!isDeliverableUser(options)) return false;
  if (!process.env.RESEND_API_KEY?.trim()) return false;

  const eventKey = `lifecycle:${options.event}:${options.userId}`;
  const claimId = await claimEmailDelivery({
    eventKey,
    template: `event:${options.event}`,
    userId: options.userId,
  });
  if (!claimId) return false;

  try {
    await ensureLifecycleContact(options);
    const client = getResendClient();
    if (!client) throw new Error("RESEND_API_KEY is required.");
    const { data, error } = await client.events.send({
      event: options.event,
      email: options.email.trim().toLowerCase(),
      payload: {
        user_id: options.userId,
        app_url: "https://pearl.diy",
        ...options.payload,
      },
    });
    if (error) throw new Error(error.message);
    await completeEmailDelivery(
      claimId,
      data ? `${data.event}:${options.userId}` : undefined,
    );
    return true;
  } catch (error) {
    await failEmailDelivery(claimId, error);
    throw error;
  }
}
