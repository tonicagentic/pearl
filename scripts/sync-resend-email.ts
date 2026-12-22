import { Resend } from "resend";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  type EmailTemplateId,
  renderEmail,
} from "../lib/email/templates.ts";

const apiKey = process.env.RESEND_API_KEY?.trim();
if (!apiKey) {
  throw new Error("RESEND_API_KEY is required.");
}

const resend = new Resend(apiKey);
const from =
  process.env.RESEND_FROM_EMAIL?.trim() || "Pearl <noreply@pearl.diy>";
const replyTo =
  process.env.RESEND_REPLY_TO_EMAIL?.trim() || "support@pearl.diy";

function assertData<T>(
  result: { data: T | null; error: { message?: string } | null },
  operation: string,
): T {
  if (result.error || !result.data) {
    throw new Error(
      `${operation}: ${result.error?.message || "Resend returned no data."}`,
    );
  }
  return result.data;
}

async function ensureTopic(
  name: string,
  description: string,
): Promise<string> {
  const listed = assertData(await resend.topics.list(), "List topics");
  const existing = listed.data.find((topic) => topic.name === name);
  if (existing) return existing.id;
  return assertData(
    await resend.topics.create({
      name,
      description,
      // New contacts receive these messages until they use topic unsubscribe.
      defaultSubscription: "opt_in",
    }),
    `Create ${name} topic`,
  ).id;
}

async function ensureSegment(name: string): Promise<string> {
  const listed = assertData(await resend.segments.list(), "List segments");
  const existing = listed.data.find((segment) => segment.name === name);
  if (existing) return existing.id;
  return assertData(
    await resend.segments.create({ name }),
    `Create ${name} segment`,
  ).id;
}

async function ensureEvent(
  name: string,
  schema: Record<string, "string" | "number" | "boolean" | "date">,
): Promise<void> {
  const existing = await resend.events.get(name);
  if (existing.data) {
    const updated = await resend.events.update(name, { schema });
    assertData(updated, `Update ${name} event`);
    return;
  }
  assertData(
    await resend.events.create({ name, schema }),
    `Create ${name} event`,
  );
}

async function ensureTemplate(options: {
  readonly id: EmailTemplateId;
  readonly alias: string;
  readonly name: string;
  readonly variables: Parameters<typeof renderEmail>[1];
}): Promise<string> {
  const rendered = renderEmail(
    options.id,
    options.variables as never,
  );
  const payload = {
    name: options.name,
    alias: options.alias,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    from,
    replyTo,
    variables: [{ key: "name", type: "string" as const, fallbackValue: "there" }],
  };
  const existing = await resend.templates.get(options.alias);
  let templateId: string;
  if (existing.data) {
    templateId = existing.data.id;
    assertData(
      await resend.templates.update(options.alias, payload),
      `Update ${options.name} template`,
    );
  } else {
    templateId = assertData(
      await resend.templates.create(payload),
      `Create ${options.name} template`,
    ).id;
  }
  assertData(
    await resend.templates.publish(templateId),
    `Publish ${options.name} template`,
  );
  return templateId;
}

const onboardingTopicId = await ensureTopic(
  "Pearl onboarding tips",
  "A short four-message series that helps new users get useful work done.",
);
const productUpdatesTopicId = await ensureTopic(
  "Pearl product updates",
  "Twice-monthly notes about useful features and improvements.",
);
const productUpdatesSegmentId = await ensureSegment("Pearl product updates");

await ensureEvent("user.created", {
  user_id: "string",
  app_url: "string",
});
await ensureEvent("onboarding.completed", {
  user_id: "string",
  focus_ids: "string",
});

const variableName = "{{{name}}}";
const appUrl = "https://pearl.diy";
const lifecycleTemplates = {
  welcome: await ensureTemplate({
    id: "lifecycle.welcome",
    alias: "pearl-lifecycle-welcome",
    name: "Pearl lifecycle — welcome",
    variables: { name: variableName, appUrl },
  }),
  day1: await ensureTemplate({
    id: "lifecycle.day-1",
    alias: "pearl-lifecycle-day-1",
    name: "Pearl lifecycle — day 1",
    variables: { name: variableName, appUrl },
  }),
  day3: await ensureTemplate({
    id: "lifecycle.day-3",
    alias: "pearl-lifecycle-day-3",
    name: "Pearl lifecycle — day 3",
    variables: { name: variableName, appUrl },
  }),
  day7: await ensureTemplate({
    id: "lifecycle.day-7",
    alias: "pearl-lifecycle-day-7",
    name: "Pearl lifecycle — day 7",
    variables: { name: variableName, appUrl },
  }),
};

const steps = [
  {
    key: "new-user",
    type: "trigger" as const,
    config: { eventName: "user.created" },
  },
  {
    key: "welcome",
    type: "send_email" as const,
    config: {
      template: {
        id: lifecycleTemplates.welcome,
        variables: { name: { var: "contact.first_name" } },
      },
      from,
      replyTo,
      topicId: onboardingTopicId,
    },
  },
  { key: "day-1-delay", type: "delay" as const, config: { duration: "1d" } },
  {
    key: "activation",
    type: "wait_for_event" as const,
    config: { eventName: "onboarding.completed", timeout: "1m" },
  },
  {
    key: "day-1",
    type: "send_email" as const,
    config: {
      template: {
        id: lifecycleTemplates.day1,
        variables: { name: { var: "contact.first_name" } },
      },
      from,
      replyTo,
      topicId: onboardingTopicId,
    },
  },
  { key: "day-3-delay", type: "delay" as const, config: { duration: "2d" } },
  {
    key: "day-3",
    type: "send_email" as const,
    config: {
      template: {
        id: lifecycleTemplates.day3,
        variables: { name: { var: "contact.first_name" } },
      },
      from,
      replyTo,
      topicId: onboardingTopicId,
    },
  },
  { key: "day-7-delay", type: "delay" as const, config: { duration: "4d" } },
  {
    key: "day-7",
    type: "send_email" as const,
    config: {
      template: {
        id: lifecycleTemplates.day7,
        variables: { name: { var: "contact.first_name" } },
      },
      from,
      replyTo,
      topicId: onboardingTopicId,
    },
  },
];
const connections = [
  { from: "new-user", to: "welcome" },
  { from: "welcome", to: "day-1-delay" },
  { from: "day-1-delay", to: "activation" },
  { from: "activation", to: "day-1", type: "event_received" as const },
  { from: "activation", to: "day-1", type: "timeout" as const },
  { from: "day-1", to: "day-3-delay" },
  { from: "day-3-delay", to: "day-3" },
  { from: "day-3", to: "day-7-delay" },
  { from: "day-7-delay", to: "day-7" },
];

const configuredAutomationId =
  process.env.RESEND_ONBOARDING_AUTOMATION_ID?.trim();
let onboardingAutomationId = configuredAutomationId;
if (configuredAutomationId) {
  const existing = await resend.automations.get(configuredAutomationId);
  if (!existing.data) {
    throw new Error(
      `RESEND_ONBOARDING_AUTOMATION_ID is invalid: ${existing.error?.message}`,
    );
  }
} else {
  const listed = assertData(
    await resend.automations.list(),
    "List automations",
  );
  onboardingAutomationId = listed.data.find(
    (automation) => automation.name === "Pearl new-user onboarding",
  )?.id;
}

if (!onboardingAutomationId) {
  onboardingAutomationId = assertData(
    await resend.automations.create({
      name: "Pearl new-user onboarding",
      status: "enabled",
      steps,
      connections,
    }),
    "Create onboarding automation",
  ).id;
}

const inboxes = assertData(await resend.inboxes.list(), "List inboxes");
let supportInboxId =
  process.env.RESEND_SUPPORT_INBOX_ID?.trim() ||
  inboxes.data.find((inbox) => inbox.email_address === "support@pearl.diy")?.id;
if (!supportInboxId) {
  const createdInbox = await resend.inboxes.create({
    emailAddress: "support@pearl.diy",
    name: "Pearl support",
    fromName: "Pearl Support",
  });
  if (createdInbox.error) {
    console.warn(
      `Support inbox was not created: ${createdInbox.error.message}. Verify pearl.diy for receiving in Resend, then rerun.`,
    );
  } else {
    supportInboxId = createdInbox.data?.id;
  }
}

const appOrigin = (
  process.env.BETTER_AUTH_URL?.trim() || "https://pearl.diy"
).replace(/\/+$/, "");
const webhookEndpoint = `${appOrigin}/api/webhooks/resend`;
const webhooks = assertData(await resend.webhooks.list(), "List webhooks");
let webhookSecret: string | undefined;
if (!webhooks.data.some((webhook) => webhook.endpoint === webhookEndpoint)) {
  const webhook = assertData(
    await resend.webhooks.create({
      endpoint: webhookEndpoint,
      events: ["email.received", "inbox.email.received"],
    }),
    "Create Resend inbound webhook",
  );
  webhookSecret = webhook.signing_secret;
}

if (webhookSecret) {
  const secretPath = resolve(import.meta.dirname, "../.env.resend-sync.local");
  await writeFile(
    secretPath,
    `# Copy into .env.local / Vercel, then delete this file.\nRESEND_WEBHOOK_SECRET=${webhookSecret}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
  console.warn(
    `New webhook signing secret written to ${secretPath}. Copy it to the environment, then delete the file.`,
  );
}

console.log(
  JSON.stringify(
    {
      RESEND_ONBOARDING_TOPIC_ID: onboardingTopicId,
      RESEND_PRODUCT_UPDATES_TOPIC_ID: productUpdatesTopicId,
      RESEND_PRODUCT_UPDATES_SEGMENT_ID: productUpdatesSegmentId,
      RESEND_ONBOARDING_AUTOMATION_ID: onboardingAutomationId,
      RESEND_SUPPORT_INBOX_ID: supportInboxId,
      ...(webhookSecret
        ? { RESEND_WEBHOOK_SECRET: "written to .env.resend-sync.local" }
        : {
            RESEND_WEBHOOK_SECRET:
              "unchanged — keep the signing secret already configured",
          }),
      lifecycleTemplates,
    },
    null,
    2,
  ),
);
