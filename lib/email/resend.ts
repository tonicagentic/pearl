import { Resend } from "resend";
import {
  type EmailTemplateId,
  type EmailTemplateVariables,
  renderEmail,
} from "@/lib/email/templates";

const DEFAULT_FROM = "Pearl <noreply@pearl.diy>";
const DEFAULT_REPLY_TO = "support@pearl.diy";

export function getResendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }
  return new Resend(apiKey);
}

function getFromAddress(): string {
  return process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM;
}

function getReplyToAddress(): string {
  return process.env.RESEND_REPLY_TO_EMAIL?.trim() || DEFAULT_REPLY_TO;
}

/** Send a transactional email via Resend. Throws if the API key is missing. */
export async function sendEmail(options: {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html?: string;
  readonly replyTo?: string;
  readonly tags?: readonly { readonly name: string; readonly value: string }[];
  readonly idempotencyKey?: string;
}): Promise<string> {
  const client = getResendClient();
  if (!client) {
    throw new Error(
      "RESEND_API_KEY is not set. Install the Resend marketplace integration.",
    );
  }

  const { data, error } = await client.emails.send(
    {
      from: getFromAddress(),
      replyTo: options.replyTo ?? getReplyToAddress(),
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html,
      tags: options.tags ? [...options.tags] : undefined,
    },
    options.idempotencyKey
      ? { idempotencyKey: options.idempotencyKey }
      : undefined,
  );

  if (error) {
    throw new Error(error.message || "Failed to send email via Resend.");
  }
  if (!data?.id) {
    throw new Error("Resend accepted the email without returning an id.");
  }
  return data.id;
}

export async function sendTemplateEmail<K extends EmailTemplateId>(options: {
  readonly to: string;
  readonly template: K;
  readonly variables: EmailTemplateVariables[K];
  readonly idempotencyKey?: string;
}): Promise<string> {
  const email = renderEmail(options.template, options.variables);
  return sendEmail({
    to: options.to,
    subject: email.subject,
    text: email.text,
    html: email.html,
    idempotencyKey: options.idempotencyKey,
    tags: [
      { name: "template", value: email.id.replaceAll(".", "_") },
      { name: "category", value: email.category.replaceAll("-", "_") },
    ],
  });
}

/** Password-reset mail used by Better Auth's sendResetPassword hook. */
export async function sendPasswordResetEmail(options: {
  readonly to: string;
  readonly url: string;
}): Promise<void> {
  await sendTemplateEmail({
    to: options.to,
    template: "auth.password-reset",
    variables: { url: options.url },
  });
}

/** Notify that a Pearl automation finished (or failed). */
export async function sendAutomationFinishedEmail(options: {
  readonly to: string;
  readonly automationName: string;
  readonly chatUrl: string;
  readonly failed?: boolean;
}): Promise<void> {
  await sendTemplateEmail({
    to: options.to,
    template: "automation.finished",
    variables: {
      automationName: options.automationName,
      chatUrl: options.chatUrl,
      failed: options.failed,
    },
  });
}

/** Email verification / change confirmation used by Better Auth. */
export async function sendVerificationLinkEmail(options: {
  readonly to: string;
  readonly url: string;
  readonly subject?: string;
}): Promise<void> {
  await sendTemplateEmail({
    to: options.to,
    template: "auth.verify-email",
    variables: {
      url: options.url,
      subject: options.subject,
    },
  });
}
