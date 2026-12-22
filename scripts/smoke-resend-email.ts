import { Resend } from "resend";
import { sendTemplateEmail } from "../lib/email/resend.ts";
import { formatEmailDate, renderEmail } from "../lib/email/templates.ts";

const apiKey = process.env.RESEND_API_KEY?.trim();
const sendOnly = process.argv.includes("--send-only");
const inbox =
  process.env.RESEND_E2E_INBOX?.trim() ||
  (sendOnly ? "delivered@resend.dev" : "");
if (!apiKey || !inbox) {
  throw new Error(
    "RESEND_API_KEY and RESEND_E2E_INBOX are required (or use --send-only with Resend's delivered test address).",
  );
}

const resend = new Resend(apiKey);
let domain: { id: string; status: string } | undefined;
if (!sendOnly) {
  const domains = await resend.domains.list();
  if (domains.error || !domains.data) {
    throw new Error(domains.error?.message || "Could not list Resend domains.");
  }
  domain = domains.data.data.find((item) => item.name === "pearl.diy");
  if (!domain || domain.status !== "verified") {
    throw new Error("pearl.diy is not verified in Resend.");
  }
}
const run = `smoke-${Date.now()}`;
const transactionalIds = await Promise.all([
  sendTemplateEmail({
    to: inbox,
    template: "auth.password-reset",
    variables: {
      name: "Email reviewer",
      url: "https://pearl.diy/reset-password?token=resend-smoke-preview",
    },
    idempotencyKey: `${run}-password`,
  }),
  sendTemplateEmail({
    to: inbox,
    template: "support.acknowledgement",
    variables: {
      name: "Email reviewer",
      subject: "Resend smoke test",
    },
    idempotencyKey: `${run}-support`,
  }),
]);

if (sendOnly) {
  console.log(
    JSON.stringify(
      {
        mode: "send-only",
        providerAcceptedIds: transactionalIds,
        inbox,
        note: "Use a full-access provisioning key for domains, topics, templates, automations, inboxes, webhooks, and status polling.",
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const existingContact = await resend.contacts.get(inbox);
if (existingContact.data) {
  await resend.contacts.update({
    email: inbox,
    firstName: "Email reviewer",
  });
} else {
  const created = await resend.contacts.create({
    email: inbox,
    firstName: "Email reviewer",
  });
  if (created.error) throw new Error(created.error.message);
}
const lifecycle = await resend.events.send({
  event: "user.created",
  email: inbox,
  payload: { user_id: run, app_url: "https://pearl.diy" },
});
if (lifecycle.error) throw new Error(lifecycle.error.message);

let broadcastId: string | null = null;
const segmentId = process.env.RESEND_PRODUCT_UPDATES_SEGMENT_ID?.trim();
const topicId = process.env.RESEND_PRODUCT_UPDATES_TOPIC_ID?.trim();
if (segmentId && topicId) {
  const rendered = renderEmail("product.update", {
    name: "{{{contact.first_name|there}}}",
    dateLabel: formatEmailDate(),
    intro: "This is a non-sending review draft created by Pearl’s email smoke test.",
    items: [
      "Transactional delivery reached Resend.",
      "The lifecycle trigger was accepted.",
      "This broadcast remains a draft.",
    ],
    changelogUrl: "https://pearl.diy/changelog",
  });
  const broadcast = await resend.broadcasts.create({
    name: `Pearl email smoke — ${run}`,
    segmentId,
    topicId,
    from:
      process.env.RESEND_FROM_EMAIL?.trim() ||
      "Pearl <noreply@pearl.diy>",
    replyTo:
      process.env.RESEND_REPLY_TO_EMAIL?.trim() || "support@pearl.diy",
    subject: `[Review only] ${rendered.subject}`,
    previewText: rendered.preheader,
    html: rendered.html,
    text: rendered.text,
    send: false,
  });
  if (broadcast.error) throw new Error(broadcast.error.message);
  broadcastId = broadcast.data?.id ?? null;
}

await new Promise((resolve) => setTimeout(resolve, 2_000));
const statuses = await Promise.all(
  transactionalIds.map(async (id) => {
    const result = await resend.emails.get(id);
    if (result.error) throw new Error(result.error.message);
    return {
      id,
      lastEvent: result.data?.last_event,
      subject: result.data?.subject,
    };
  }),
);

let automationRuns: unknown = null;
const automationId = process.env.RESEND_ONBOARDING_AUTOMATION_ID?.trim();
if (automationId) {
  const result = await resend.automations.runs.list({
    automationId,
    limit: 5,
  });
  if (result.error) throw new Error(result.error.message);
  automationRuns = result.data?.data ?? [];
}

console.log(
  JSON.stringify(
    {
      domain: domain ? { id: domain.id, status: domain.status } : null,
      transactional: statuses,
      lifecycleEvent: lifecycle.data?.event,
      automationRuns,
      broadcastDraftId: broadcastId,
      inbox,
    },
    null,
    2,
  ),
);
