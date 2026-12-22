export type EmailCategory = "transactional" | "lifecycle" | "product-updates";

type CommonVariables = {
  readonly name?: string;
};

export type EmailTemplateVariables = {
  "auth.password-reset": CommonVariables & { readonly url: string };
  "auth.verify-email": CommonVariables & {
    readonly url: string;
    readonly subject?: string;
  };
  "automation.finished": CommonVariables & {
    readonly automationName: string;
    readonly chatUrl: string;
    readonly failed?: boolean;
  };
  "support.acknowledgement": CommonVariables & {
    readonly subject: string;
  };
  "lifecycle.welcome": CommonVariables & { readonly appUrl: string };
  "lifecycle.day-1": CommonVariables & { readonly appUrl: string };
  "lifecycle.day-3": CommonVariables & { readonly appUrl: string };
  "lifecycle.day-7": CommonVariables & { readonly appUrl: string };
  "account.password-changed": CommonVariables & {
    readonly securityUrl: string;
  };
  "account.signin-method-changed": CommonVariables & {
    readonly provider: string;
    readonly action: "linked" | "unlinked";
    readonly securityUrl: string;
  };
  "account.email-changed": CommonVariables & {
    readonly oldEmail?: string;
    readonly newEmail: string;
    readonly securityUrl: string;
  };
  "account.deleted": CommonVariables & {
    readonly supportUrl: string;
  };
  "account.new-device-signin": CommonVariables & {
    readonly device: string;
    readonly location: string;
    readonly time: string;
    readonly securityUrl: string;
  };
  "account.export-ready": CommonVariables & {
    readonly downloadUrl: string;
    readonly expiresAt: string;
  };
  "account.connection-changed": CommonVariables & {
    readonly connection: string;
    readonly action: "connected" | "disconnected";
    readonly connectionsUrl: string;
  };
  "billing.payment-failed": CommonVariables & {
    readonly billingUrl: string;
    readonly provider: "Stripe" | "Apple";
  };
  "billing.subscription-ended": CommonVariables & {
    readonly billingUrl: string;
    readonly accessEndsAt?: string;
  };
  "billing.apple-cancel-reminder": CommonVariables & {
    readonly subscriptionsUrl: string;
  };
  "billing.subscription-activated": CommonVariables & {
    readonly billingUrl: string;
    readonly planName: string;
  };
  "billing.renewal": CommonVariables & {
    readonly billingUrl: string;
    readonly renewsAt: string;
  };
  "billing.refund": CommonVariables & {
    readonly billingUrl: string;
    readonly amount: string;
  };
  "billing.usage-pack": CommonVariables & {
    readonly billingUrl: string;
    readonly amount: string;
  };
  "billing.usage-warning": CommonVariables & {
    readonly billingUrl: string;
    readonly remaining: string;
  };
  "finance.reconnect-required": CommonVariables & {
    readonly institution: string;
    readonly financesUrl: string;
  };
  "monitor.detected": CommonVariables & {
    readonly monitorName: string;
    readonly summary: string;
    readonly resultUrl: string;
  };
  "automation.status-changed": CommonVariables & {
    readonly automationName: string;
    readonly action: "created" | "disabled";
    readonly automationsUrl: string;
  };
  "incident.service-notice": CommonVariables & {
    readonly title: string;
    readonly summary: string;
    readonly statusUrl: string;
  };
  "product.update": CommonVariables & {
    readonly dateLabel: string;
    readonly intro: string;
    readonly items: readonly string[];
    readonly changelogUrl: string;
  };
};

export type EmailTemplateId = keyof EmailTemplateVariables;

export type RenderedEmail = {
  readonly id: EmailTemplateId;
  readonly category: EmailCategory;
  readonly topic: "onboarding" | "product-updates" | null;
  readonly subject: string;
  readonly preheader: string;
  readonly html: string;
  readonly text: string;
};

type EmailContent = {
  readonly category?: EmailCategory;
  readonly topic?: RenderedEmail["topic"];
  readonly layout?: "transactional" | "editorial";
  readonly subject: string;
  readonly preheader: string;
  readonly eyebrow?: string;
  readonly dateLabel?: string;
  readonly heading: string;
  readonly deck?: string;
  readonly paragraphs: readonly string[];
  readonly cta?: { readonly label: string; readonly url: string };
  readonly details?: readonly { readonly label: string; readonly value: string }[];
  readonly footnote?: string;
  readonly bullets?: readonly string[];
  readonly sections?: readonly {
    readonly heading: string;
    readonly body?: string;
  }[];
};

const APP_URL = "https://pearl.diy";
const SUPPORT_EMAIL = "support@pearl.diy";
const UNSUBSCRIBE_TOKEN = "{{{RESEND_UNSUBSCRIBE_URL}}}";
const COMPANY_COPYRIGHT = "© 2026 Tonic Agentic";
const MARKETING_ADDRESS = "Boulder, Colorado 80302";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeUrl(value: string): string {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") {
      return url.toString();
    }
  } catch {
    // Fall through to the safe product homepage.
  }
  return APP_URL;
}

function greeting(name?: string): string {
  const firstName = name?.trim().split(/\s+/)[0];
  return firstName ? `Hi ${firstName},` : "Hi,";
}

export function formatEmailDate(date = new Date()): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function renderLayout(content: EmailContent): Omit<RenderedEmail, "id"> {
  const category = content.category ?? "transactional";
  const topic = content.topic ?? null;
  const editorial = content.layout === "editorial";
  const details = content.details?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0">${content.details
        .map(
          ({ label, value }) =>
            `<tr><td style="padding:10px 0;color:#76716b;font-size:13px">${escapeHtml(label)}</td><td align="right" style="padding:10px 0;color:#0d0d0d;font-size:13px;font-weight:600">${escapeHtml(value)}</td></tr>`,
        )
        .join("")}</table>`
    : "";
  const bullets = content.bullets?.length
    ? `<ul style="margin:16px 0 0;padding-left:21px;color:#55514c;font-size:15px;line-height:1.65">${content.bullets
        .map((item) => `<li style="margin:0 0 10px">${escapeHtml(item)}</li>`)
        .join("")}</ul>`
    : "";
  const sections = content.sections?.length
    ? `<div style="margin:30px 0 0">${content.sections
        .map(
          ({ heading, body }) =>
            `<section style="margin:0 0 28px"><h2 style="margin:0 0 ${body ? "9px" : "0"};color:#0d0d0d;font-size:19px;font-weight:600;line-height:1.28;letter-spacing:-.025em">${escapeHtml(heading)}</h2>${body ? `<p style="margin:0;color:#55514c;font-size:15px;line-height:1.65;letter-spacing:-.006em">${escapeHtml(body)}</p>` : ""}</section>`,
        )
        .join("")}</div>`
    : "";
  const button = content.cta
    ? editorial
      ? `<p style="margin:28px 0 8px"><a href="${escapeHtml(safeUrl(content.cta.url))}" style="color:#0d0d0d;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px;font-size:15px;font-weight:650;letter-spacing:-.01em">${escapeHtml(content.cta.label)} →</a></p>`
      : `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px"><tr><td bgcolor="#0d0d0d" style="border-radius:999px"><a href="${escapeHtml(safeUrl(content.cta.url))}" style="display:inline-block;padding:12px 19px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:650;letter-spacing:-.01em">${escapeHtml(content.cta.label)}</a></td></tr></table>`
    : "";
  const preferences =
    topic === null
      ? ""
      : `<br>${MARKETING_ADDRESS}<br><a href="${UNSUBSCRIBE_TOKEN}" style="color:#77736d;text-decoration:underline">Manage email preferences</a>`;
  const paragraphs = content.paragraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 14px;color:#55514c;font-size:15px;line-height:1.65;letter-spacing:-.006em">${escapeHtml(paragraph)}</p>`,
    )
    .join("");

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(content.subject)}</title><style>@media only screen and (max-width:620px){.pearl-shell{padding:30px 22px!important}.pearl-title{font-size:${editorial ? "33px" : "28px"}!important}.pearl-deck{font-size:17px!important}}</style></head>
<body style="margin:0;background:#fcfbfa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0d0d0d">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(content.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fcfbfa"><tr><td class="pearl-shell" align="center" style="padding:${editorial ? "48px 24px" : "42px 16px"}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" data-layout="${editorial ? "editorial" : "transactional"}" style="max-width:${editorial ? "620px" : "580px"}">
<tr><td style="padding:0 2px ${editorial ? "34px" : "22px"}"><a href="${APP_URL}" style="color:#0d0d0d;text-decoration:none"><img src="${APP_URL}/pearl-email-lockup.png" width="156" height="34" alt="Pearl" style="display:block;border:0;width:156px;height:34px"></a></td></tr>
<tr><td style="padding:${editorial ? "20px" : "24px"} 2px">
${content.dateLabel ? `<p style="margin:0 0 24px;color:#77736d;font-size:12px;line-height:1.4">${escapeHtml(content.dateLabel)}</p>` : ""}
${content.eyebrow ? `<p style="margin:0 0 11px;color:#77736d;font-size:11px;font-weight:650;letter-spacing:.09em;text-transform:uppercase">${escapeHtml(content.eyebrow)}</p>` : ""}
<h1 class="pearl-title" style="margin:0 0 ${content.deck ? "13px" : "20px"};color:#0d0d0d;font-size:${editorial ? "40px" : "29px"};font-weight:600;line-height:${editorial ? "1.06" : "1.12"};letter-spacing:-.04em">${escapeHtml(content.heading)}</h1>
${content.deck ? `<p class="pearl-deck" style="margin:0 0 30px;color:#55514c;font-size:19px;line-height:1.45;letter-spacing:-.015em">${escapeHtml(content.deck)}</p>` : ""}
${paragraphs}${details}${bullets}${sections}${button}
${content.footnote ? `<p style="margin:20px 0 0;color:#77736d;font-size:12px;line-height:1.55">${escapeHtml(content.footnote)}</p>` : ""}
</td></tr>
<tr><td style="padding:${editorial ? "34px" : "20px"} 3px 0;color:#77736d;font-size:12px;line-height:1.65">Pearl · AI for your life’s work.<br>${COMPANY_COPYRIGHT}${preferences}<br><a href="mailto:${SUPPORT_EMAIL}" style="color:#77736d;text-decoration:underline">Support</a><span style="padding:0 7px;color:#c2beb8">·</span><a href="${APP_URL}/privacy" style="color:#77736d;text-decoration:underline">Privacy</a></td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    content.dateLabel,
    content.eyebrow,
    content.heading,
    content.deck,
    "",
    ...content.paragraphs,
    ...(content.details?.flatMap(({ label, value }) => [`${label}: ${value}`]) ??
      []),
    ...(content.bullets?.map((item) => `• ${item}`) ?? []),
    ...(content.sections?.flatMap(({ heading, body }) => [
      "",
      heading,
      ...(body ? [body] : []),
    ]) ?? []),
    ...(content.cta ? ["", `${content.cta.label}: ${safeUrl(content.cta.url)}`] : []),
    ...(content.footnote ? ["", content.footnote] : []),
    "",
    "Pearl · AI for your life’s work.",
    COMPANY_COPYRIGHT,
    ...(topic ? [MARKETING_ADDRESS] : []),
    `Support: ${SUPPORT_EMAIL}`,
    "Privacy: https://pearl.diy/privacy",
    ...(topic
      ? [
          `Manage email preferences: ${UNSUBSCRIBE_TOKEN}`,
        ]
      : []),
  ]
    .filter((line): line is string => typeof line === "string")
    .join("\n");

  return {
    category,
    topic,
    subject: content.subject,
    preheader: content.preheader,
    html,
    text,
  };
}

function contentFor<K extends EmailTemplateId>(
  id: K,
  variables: EmailTemplateVariables[K],
): EmailContent {
  const v = variables as Record<string, unknown>;
  const name = typeof v.name === "string" ? v.name : undefined;
  const hello = greeting(name);
  const s = (key: string) => String(v[key] ?? "");

  switch (id) {
    case "auth.password-reset":
      return {
        subject: "Reset your Pearl password",
        preheader: "Choose a new password. This link expires in one hour.",
        eyebrow: "Account security",
        heading: "Reset your password",
        paragraphs: [
          hello,
          "We received a request to reset the password for your Pearl account.",
        ],
        cta: { label: "Choose a new password", url: s("url") },
        footnote:
          "This link expires in one hour. If you did not request this, you can safely ignore this email.",
      };
    case "auth.verify-email":
      return {
        subject: s("subject") || "Verify your Pearl email",
        preheader: "Confirm this email address to continue with Pearl.",
        eyebrow: "Account security",
        heading: s("subject") || "Verify your email",
        paragraphs: [hello, "Confirm this email address to continue."],
        cta: { label: "Confirm email", url: s("url") },
        footnote:
          "This link expires in one hour. If you did not request this, you can safely ignore this email.",
      };
    case "automation.finished": {
      const failed = Boolean(v.failed);
      const automationName = s("automationName").trim() || "Automation";
      return {
        subject: failed
          ? `Pearl couldn't finish “${automationName}”`
          : `Your automation “${automationName}” finished`,
        preheader: failed
          ? "Open the chat to see what happened."
          : "Your scheduled work is ready.",
        eyebrow: "Automation",
        heading: failed ? "Your automation needs attention" : "Your work is ready",
        paragraphs: [
          hello,
          failed
            ? `Pearl ran into a problem while running “${automationName}”.`
            : `Pearl finished the scheduled run for “${automationName}”.`,
        ],
        cta: { label: "Open the chat", url: s("chatUrl") },
      };
    }
    case "support.acknowledgement":
      return {
        subject: `We received your message: ${s("subject")}`,
        preheader: "Pearl support has your message.",
        eyebrow: "Support",
        heading: "We have your message",
        paragraphs: [
          hello,
          "Your message reached Pearl support. We’ll reply as soon as we can; add anything else by replying here.",
        ],
        footnote: "Please do not send passwords, payment details, or recovery codes.",
      };
    case "lifecycle.welcome":
      return {
        category: "lifecycle",
        topic: "onboarding",
        layout: "editorial",
        subject: "Welcome to Pearl",
        preheader: "A calm place to think, organize, and follow through.",
        eyebrow: "Getting started · 1 of 4",
        heading: "Bring Pearl one real thing",
        deck: "The best first step is the work already on your mind.",
        paragraphs: [
          hello,
          "Bring a decision, a messy project, a document, or a task you keep carrying. Drop it in as it is; you do not need to organize it first.",
        ],
        cta: { label: "Start a conversation", url: s("appUrl") },
      };
    case "lifecycle.day-1":
      return {
        category: "lifecycle",
        topic: "onboarding",
        layout: "editorial",
        subject: "A useful first conversation with Pearl",
        preheader: "Try a prompt that ends with a clear next step.",
        eyebrow: "Getting started · 2 of 4",
        heading: "Ask for an outcome, not just an answer",
        deck: "A useful conversation ends with something you can act on.",
        paragraphs: [
          hello,
          "Try: “Help me think this through, then turn it into a short plan with the next three actions.”",
        ],
        cta: { label: "Try it in Pearl", url: s("appUrl") },
      };
    case "lifecycle.day-3":
      return {
        category: "lifecycle",
        topic: "onboarding",
        layout: "editorial",
        subject: "Give your work somewhere to live",
        preheader: "Turn useful conversations into durable projects and tasks.",
        eyebrow: "Getting started · 3 of 4",
        heading: "Keep the useful parts",
        deck: "Turn a good conversation into work you can return to.",
        paragraphs: [
          hello,
          "When a conversation becomes real work, ask Pearl to save the plan, create the tasks, or attach it to a project.",
        ],
        cta: { label: "Open your workspace", url: s("appUrl") },
      };
    case "lifecycle.day-7":
      return {
        category: "lifecycle",
        topic: "onboarding",
        layout: "editorial",
        subject: "Let Pearl follow through",
        preheader: "Automate a brief, reminder, or recurring piece of work.",
        eyebrow: "Getting started · 4 of 4",
        heading: "Set up one thing to happen on its own",
        deck: "Let one recurring responsibility move without another system to maintain.",
        paragraphs: [
          hello,
          "Try a weekly catch-up, a recurring research brief, or a reminder tied to real context.",
        ],
        cta: { label: "Create an automation", url: s("appUrl") },
      };
    case "account.password-changed":
      return securityChange(
        hello,
        "Your Pearl password was changed",
        "The password for your Pearl account was changed.",
        s("securityUrl"),
      );
    case "account.signin-method-changed": {
      const action = s("action");
      const provider = s("provider");
      return securityChange(
        hello,
        `${provider} was ${action}`,
        `${provider} was ${action} as a sign-in method for your Pearl account.`,
        s("securityUrl"),
      );
    }
    case "account.email-changed":
      return {
        ...securityChange(
          hello,
          "Your Pearl email changed",
          "The email address on your Pearl account was changed.",
          s("securityUrl"),
        ),
        details: [
          ...(s("oldEmail")
            ? [{ label: "Previous email", value: s("oldEmail") }]
            : []),
          { label: "New email", value: s("newEmail") },
        ],
      };
    case "account.deleted":
      return {
        subject: "Your Pearl account was deleted",
        preheader: "Your account and Pearl data have been removed.",
        eyebrow: "Account",
        heading: "Your account was deleted",
        paragraphs: [
          hello,
          "Your Pearl account and associated data have been removed.",
          "If you did not request this, contact support immediately.",
        ],
        cta: { label: "Contact support", url: s("supportUrl") },
      };
    case "account.new-device-signin":
      return {
        ...securityChange(
          hello,
          "New sign-in to Pearl",
          "We noticed a sign-in from a device we have not seen before.",
          s("securityUrl"),
        ),
        details: [
          { label: "Device", value: s("device") },
          { label: "Approximate location", value: s("location") },
          { label: "Time", value: s("time") },
        ],
      };
    case "account.export-ready":
      return {
        subject: "Your Pearl export is ready",
        preheader: `Download it before ${s("expiresAt")}.`,
        eyebrow: "Your data",
        heading: "Your export is ready",
        paragraphs: [hello, "Your requested Pearl data export is ready to download."],
        cta: { label: "Download export", url: s("downloadUrl") },
        footnote: `For your privacy, this link expires ${s("expiresAt")}.`,
      };
    case "account.connection-changed": {
      const connection = s("connection");
      const action = s("action");
      return {
        subject: `${connection} ${action}`,
        preheader: `Your ${connection} connection was ${action}.`,
        eyebrow: "Connections",
        heading: `${connection} was ${action}`,
        paragraphs: [
          hello,
          `Your ${connection} connection in Pearl was ${action}.`,
        ],
        cta: { label: "Review connections", url: s("connectionsUrl") },
      };
    }
    case "billing.payment-failed":
      return {
        subject: "Your Pearl payment needs attention",
        preheader: "Update your payment method to keep access.",
        eyebrow: "Billing",
        heading: "Your payment did not go through",
        paragraphs: [
          hello,
          `${s("provider")} could not complete your latest Pearl payment. Update your payment details to avoid an interruption.`,
        ],
        cta: { label: "Review billing", url: s("billingUrl") },
      };
    case "billing.subscription-ended":
      return {
        subject: "Your Pearl subscription ended",
        preheader: "Review your plan and access.",
        eyebrow: "Billing",
        heading: "Your subscription has ended",
        paragraphs: [
          hello,
          s("accessEndsAt")
            ? `Your Pearl subscription ended. Paid access remains available until ${s("accessEndsAt")}.`
            : "Your Pearl subscription ended and paid access is no longer active.",
        ],
        cta: { label: "Review your plan", url: s("billingUrl") },
      };
    case "billing.apple-cancel-reminder":
      return {
        subject: "Cancel your Pearl subscription with Apple",
        preheader: "Deleting Pearl does not cancel an App Store subscription.",
        eyebrow: "Before you go",
        heading: "One last billing step",
        paragraphs: [
          hello,
          "Your Pearl account was deleted, but Apple controls your App Store subscription. Cancel it in Apple Subscriptions to prevent the next renewal.",
        ],
        cta: { label: "Manage Apple subscriptions", url: s("subscriptionsUrl") },
      };
    case "billing.subscription-activated":
      return billingInfo(
        hello,
        `${s("planName")} is active`,
        `Your ${s("planName")} subscription is now active.`,
        s("billingUrl"),
      );
    case "billing.renewal":
      return billingInfo(
        hello,
        "Your Pearl subscription renewed",
        `Your subscription renewed and is active through ${s("renewsAt")}.`,
        s("billingUrl"),
      );
    case "billing.refund":
      return billingInfo(
        hello,
        "Your Pearl refund was processed",
        `A refund of ${s("amount")} was processed by your payment provider.`,
        s("billingUrl"),
      );
    case "billing.usage-pack":
      return billingInfo(
        hello,
        "Usage credit added",
        `${s("amount")} in Pearl usage credit was added to your account.`,
        s("billingUrl"),
      );
    case "billing.usage-warning":
      return billingInfo(
        hello,
        "You are close to your usage limit",
        `You have ${s("remaining")} remaining in this billing period.`,
        s("billingUrl"),
      );
    case "finance.reconnect-required":
      return {
        subject: `Reconnect ${s("institution")} in Pearl`,
        preheader: "Pearl needs your help to keep financial data current.",
        eyebrow: "Finances",
        heading: "Your bank connection needs attention",
        paragraphs: [
          hello,
          `${s("institution")} asked you to reconnect. Until then, balances and transactions may stop updating.`,
        ],
        cta: { label: "Reconnect account", url: s("financesUrl") },
      };
    case "monitor.detected":
      return {
        subject: `${s("monitorName")} found something`,
        preheader: s("summary"),
        eyebrow: "Monitor",
        heading: s("monitorName"),
        paragraphs: [hello, s("summary")],
        cta: { label: "Review the result", url: s("resultUrl") },
      };
    case "automation.status-changed": {
      const action = s("action");
      return {
        subject: `Automation ${action}: ${s("automationName")}`,
        preheader: `Your Pearl automation was ${action}.`,
        eyebrow: "Automation",
        heading: `Your automation was ${action}`,
        paragraphs: [hello, `“${s("automationName")}” was ${action}.`],
        cta: { label: "Review automations", url: s("automationsUrl") },
      };
    }
    case "incident.service-notice":
      return {
        subject: s("title"),
        preheader: s("summary"),
        eyebrow: "Service notice",
        heading: s("title"),
        paragraphs: [hello, s("summary")],
        cta: { label: "View service status", url: s("statusUrl") },
      };
    case "product.update":
      return {
        category: "product-updates",
        topic: "product-updates",
        layout: "editorial",
        subject: "What’s new in Pearl",
        preheader: "A short note on what shipped recently.",
        eyebrow: "Product update",
        dateLabel: s("dateLabel"),
        heading: "What’s new in Pearl",
        deck: "A short note on useful things we shipped recently.",
        paragraphs: [hello, s("intro")],
        sections: Array.isArray(v.items)
          ? v.items.map((item) => ({ heading: String(item) }))
          : [],
        cta: { label: "Read the full changelog", url: s("changelogUrl") },
      };
  }
}

function securityChange(
  hello: string,
  title: string,
  description: string,
  securityUrl: string,
): EmailContent {
  return {
    subject: title,
    preheader: "Review this change if you do not recognize it.",
    eyebrow: "Account security",
    heading: title,
    paragraphs: [
      hello,
      description,
      "If this was you, no action is needed. If not, secure your account now.",
    ],
    cta: { label: "Review account security", url: securityUrl },
  };
}

function billingInfo(
  hello: string,
  title: string,
  description: string,
  billingUrl: string,
): EmailContent {
  return {
    subject: title,
    preheader: description,
    eyebrow: "Billing",
    heading: title,
    paragraphs: [hello, description],
    cta: { label: "Review billing", url: billingUrl },
  };
}

export function renderEmail<K extends EmailTemplateId>(
  id: K,
  variables: EmailTemplateVariables[K],
): RenderedEmail {
  return { id, ...renderLayout(contentFor(id, variables)) };
}

export type EmailPreview = {
  readonly label: string;
  readonly group: string;
  readonly email: RenderedEmail;
};

export function getEmailPreviews(): readonly EmailPreview[] {
  const appUrl = "https://pearl.diy";
  const common = { name: "Alex" };
  const preview = <K extends EmailTemplateId>(
    label: string,
    group: string,
    id: K,
    variables: EmailTemplateVariables[K],
  ): EmailPreview => ({ label, group, email: renderEmail(id, variables) });

  return [
    preview("Password reset", "Security & account", "auth.password-reset", {
      ...common,
      url: `${appUrl}/reset-password?token=preview`,
    }),
    preview("Verify email", "Security & account", "auth.verify-email", {
      ...common,
      url: `${appUrl}/api/auth/verify-email?token=preview`,
    }),
    preview("Password changed", "Security & account", "account.password-changed", {
      ...common,
      securityUrl: `${appUrl}/settings/account`,
    }),
    preview("Sign-in method linked", "Security & account", "account.signin-method-changed", {
      ...common,
      provider: "Google",
      action: "linked",
      securityUrl: `${appUrl}/settings/account`,
    }),
    preview("Sign-in method unlinked", "Security & account", "account.signin-method-changed", {
      ...common,
      provider: "Google",
      action: "unlinked",
      securityUrl: `${appUrl}/settings/account`,
    }),
    preview("Email changed", "Security & account", "account.email-changed", {
      ...common,
      oldEmail: "alex@old.example",
      newEmail: "alex@new.example",
      securityUrl: `${appUrl}/settings/account`,
    }),
    preview("Account deleted", "Security & account", "account.deleted", {
      ...common,
      supportUrl: "mailto:support@pearl.diy",
    }),
    preview("New-device sign-in", "Security & account", "account.new-device-signin", {
      ...common,
      device: "Safari on macOS",
      location: "Los Angeles, California",
      time: "December 21 at 4:15 PM PST",
      securityUrl: `${appUrl}/settings/account`,
    }),
    preview("Export ready", "Security & account", "account.export-ready", {
      ...common,
      downloadUrl: `${appUrl}/api/account/export?token=preview`,
      expiresAt: "in 24 hours",
    }),
    preview("Connection added", "Security & account", "account.connection-changed", {
      ...common,
      connection: "Gmail",
      action: "connected",
      connectionsUrl: `${appUrl}/settings/connections`,
    }),
    preview("Welcome", "Onboarding", "lifecycle.welcome", { ...common, appUrl }),
    preview("Day 1", "Onboarding", "lifecycle.day-1", { ...common, appUrl }),
    preview("Day 3", "Onboarding", "lifecycle.day-3", { ...common, appUrl }),
    preview("Day 7", "Onboarding", "lifecycle.day-7", { ...common, appUrl }),
    preview("Payment failed", "Billing", "billing.payment-failed", {
      ...common,
      billingUrl: `${appUrl}/settings/billing`,
      provider: "Stripe",
    }),
    preview("Subscription ended", "Billing", "billing.subscription-ended", {
      ...common,
      billingUrl: `${appUrl}/settings/billing`,
      accessEndsAt: "January 15, 2027",
    }),
    preview("Apple cancellation reminder", "Billing", "billing.apple-cancel-reminder", {
      ...common,
      subscriptionsUrl: "https://apps.apple.com/account/subscriptions",
    }),
    preview("Subscription activated", "Billing", "billing.subscription-activated", {
      ...common,
      billingUrl: `${appUrl}/settings/billing`,
      planName: "Pearl",
    }),
    preview("Subscription renewal", "Billing", "billing.renewal", {
      ...common,
      billingUrl: `${appUrl}/settings/billing`,
      renewsAt: "January 21, 2027",
    }),
    preview("Refund", "Billing", "billing.refund", {
      ...common,
      billingUrl: `${appUrl}/settings/billing`,
      amount: "$29.99",
    }),
    preview("Usage pack", "Billing", "billing.usage-pack", {
      ...common,
      billingUrl: `${appUrl}/settings/billing`,
      amount: "$25.00",
    }),
    preview("Usage warning", "Billing", "billing.usage-warning", {
      ...common,
      billingUrl: `${appUrl}/settings/billing`,
      remaining: "$8.40",
    }),
    preview("Reconnect bank", "Finances & monitors", "finance.reconnect-required", {
      ...common,
      institution: "Chase",
      financesUrl: `${appUrl}/finances`,
    }),
    preview("Monitor detected", "Finances & monitors", "monitor.detected", {
      ...common,
      monitorName: "Competitor pricing watch",
      summary: "A monitored pricing page changed this afternoon.",
      resultUrl: `${appUrl}/chat/preview`,
    }),
    preview("Automation finished", "Automations", "automation.finished", {
      ...common,
      automationName: "Friday catch-up",
      chatUrl: `${appUrl}/chat/preview`,
    }),
    preview("Automation failed", "Automations", "automation.finished", {
      ...common,
      automationName: "Friday catch-up",
      chatUrl: `${appUrl}/chat/preview`,
      failed: true,
    }),
    preview("Automation created", "Automations", "automation.status-changed", {
      ...common,
      automationName: "Friday catch-up",
      action: "created",
      automationsUrl: `${appUrl}/automations`,
    }),
    preview("Support acknowledgement", "Support & service", "support.acknowledgement", {
      ...common,
      subject: "A question about my account",
    }),
    preview("Service notice", "Support & service", "incident.service-notice", {
      ...common,
      title: "Pearl is recovering from an interruption",
      summary:
        "Chat replies were delayed for some people. Service is recovering, and no data was lost.",
      statusUrl: "https://status.pearl.diy",
    }),
    preview("Product update", "Product updates", "product.update", {
      ...common,
      dateLabel: "December 15, 2026",
      intro: "Here are the changes most likely to make Pearl more useful this month.",
      items: [
        "A calmer first-run experience that gets you to useful work faster.",
        "More reliable mobile chat streaming and clearer automation alerts.",
        "A dedicated brand and changelog page.",
      ],
      changelogUrl: `${appUrl}/changelog`,
    }),
  ];
}
