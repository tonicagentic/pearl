import type { WebhookEventPayload } from "resend";
import { runClaimedEmail } from "@/lib/db/email-delivery";
import { sendTemplateEmail } from "@/lib/email/resend";

type InboundMessage = {
  readonly id: string;
  readonly from: string;
  readonly subject: string;
};

function extractAddress(value: string): string | null {
  const bracketed = /<([^<>@\s]+@[^<>@\s]+)>/.exec(value)?.[1];
  const candidate = (bracketed ?? value).trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(candidate) ? candidate : null;
}

export function shouldAcknowledgeSupportMessage(
  message: InboundMessage,
): boolean {
  const from = extractAddress(message.from);
  if (!from) return false;
  if (
    from.endsWith("@pearl.diy") ||
    /^(mailer-daemon|postmaster|no-?reply|notifications?)@/.test(from)
  ) {
    return false;
  }
  const subject = message.subject.trim().toLowerCase();
  return !(
    subject.startsWith("automatic reply") ||
    subject.startsWith("auto:") ||
    subject.startsWith("out of office") ||
    subject.startsWith("undeliverable") ||
    subject.startsWith("delivery status notification")
  );
}

function inboundMessageFromEvent(
  event: WebhookEventPayload,
): InboundMessage | null {
  if (event.type === "email.received") {
    return {
      id: event.data.email_id,
      from: event.data.from,
      subject: event.data.subject || "Your message",
    };
  }
  if (event.type === "inbox.email.received" && event.data.email) {
    return {
      id: event.data.email_id,
      from: event.data.email.from,
      subject: event.data.email.subject || "Your message",
    };
  }
  return null;
}

export async function handleResendSupportEvent(
  event: WebhookEventPayload,
): Promise<"ignored" | "duplicate" | "acknowledged"> {
  const message = inboundMessageFromEvent(event);
  if (!message || !shouldAcknowledgeSupportMessage(message)) return "ignored";
  const to = extractAddress(message.from);
  if (!to) return "ignored";

  const sent = await runClaimedEmail({
    eventKey: `resend-inbound:${message.id}`,
    template: "support.acknowledgement",
    send: (idempotencyKey) =>
      sendTemplateEmail({
        to,
        template: "support.acknowledgement",
        variables: { subject: message.subject },
        idempotencyKey,
      }),
  });
  return sent ? "acknowledged" : "duplicate";
}
