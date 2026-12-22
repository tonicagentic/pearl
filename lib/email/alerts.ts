import { eq } from "drizzle-orm";
import { runClaimedEmail } from "@/lib/db/email-delivery";
import { db } from "@/lib/db/client";
import { user } from "@/lib/db/schema";
import { sendTemplateEmail } from "@/lib/email/resend";
import type {
  EmailTemplateId,
  EmailTemplateVariables,
} from "@/lib/email/templates";

type WithoutName<T> = T extends object ? Omit<T, "name"> : T;

export async function sendUserAlert<K extends EmailTemplateId>(options: {
  readonly userId: string;
  readonly eventKey: string;
  readonly template: K;
  readonly variables: WithoutName<EmailTemplateVariables[K]>;
}): Promise<"sent" | "duplicate" | "skipped"> {
  if (!process.env.RESEND_API_KEY?.trim()) return "skipped";

  const [recipient] = await db
    .select({
      email: user.email,
      name: user.name,
      isAnonymous: user.isAnonymous,
    })
    .from(user)
    .where(eq(user.id, options.userId))
    .limit(1);
  const email = recipient?.email.trim().toLowerCase();
  if (
    !recipient ||
    recipient.isAnonymous ||
    !email ||
    email.endsWith("@anonymous.pearl.local") ||
    email === "local@eve.dev"
  ) {
    return "skipped";
  }

  const messageId = await runClaimedEmail({
    userId: options.userId,
    eventKey: options.eventKey,
    template: options.template,
    send: (idempotencyKey) =>
      sendTemplateEmail({
        to: email,
        template: options.template,
        variables: {
          ...options.variables,
          name: recipient.name,
        } as EmailTemplateVariables[K],
        idempotencyKey,
      }),
  });
  return messageId ? "sent" : "duplicate";
}
