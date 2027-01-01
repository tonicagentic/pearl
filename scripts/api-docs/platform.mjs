import { z } from "zod";
import { CLIENT_MODEL_KEYS, DEFAULT_CLIENT_MODEL_KEY } from "../../agent/model-selection.ts";
import { body, error, id, json, publicAccess, redirect, signedIn, text } from "./schema.mjs";

const str = z.string();
const flag = z.boolean();
const count = z.number().int().nonnegative();
const integer = z.number().int();
const number = z.number();
const dateTime = z.iso.datetime();
const url = z.url();
const ok = z.literal(true);
const okBody = z.object({ ok });
const received = z.literal(true);
const notSignedIn = error("No authenticated viewer with database-backed storage.");
const cacheForHour = { "Cache-Control": { schema: { type: "string", const: "public, max-age=3600" } } };
const rateLimited = {
  ...error("Too many requests."),
  headers: { "Retry-After": { description: "Seconds until retry.", schema: { type: "integer", minimum: 0 } } },
};

const tags = {
  platform: "Platform discovery",
  provider: "Provider callbacks",
  job: "Scheduled jobs",
  internal: "Internal service",
  development: "Local / test only",
  billing: "Billing",
  settings: "Diagnostics settings",
  capabilities: "Capabilities",
  usage: "Usage",
  web: "Public web routes",
};

const billingReason = z.enum([
  "unpaid", "payment_failed", "cap_reached", "trial_cap_reached",
  "guest_limit_reached", "billing_misconfigured",
]).nullable();
const billingStatusFlags = {
  allowed: flag,
  exempt: flag,
  free: flag,
  trial: flag,
  guest: flag,
  needsCheckout: flag,
  needsSignup: flag,
  guestMessageCount: count,
  guestMessageLimit: count,
};
const billingStatus = z.discriminatedUnion("enabled", [
  z.object({
    enabled: z.literal(false),
    allowed: ok,
    exempt: z.literal(false),
    tier: z.literal("disabled"),
    free: z.literal(false),
    modelAccess: z.literal("full"),
    trial: z.literal(false),
    guest: z.literal(false),
    needsCheckout: z.literal(false),
    needsSignup: z.literal(false),
    guestMessageCount: z.literal(0),
    guestMessageLimit: z.literal(3),
  }),
  z.object({
    enabled: ok,
    ...billingStatusFlags,
    tier: z.enum(["disabled", "exempt", "guest", "free", "paid"]),
    modelAccess: z.enum(["token-pass", "full"]),
    reason: billingReason,
    message: str.nullable(),
    status: str.nullable(),
    usageCapCents: integer.nullable(),
    spentCents: integer,
    reservedCents: integer,
    remainingCents: count.nullable(),
    includedUsageCents: integer,
    subscriptionPriceCents: integer,
    defaultSpendCapCents: integer,
    trialCapCents: integer,
    periodStart: dateTime.nullable(),
    periodEnd: dateTime.nullable(),
    paymentProvider: z.enum(["stripe", "apple"]).nullable(),
    prepaidCreditCents: integer,
    hasAppleSubscription: flag,
    hasExtendedUsageBilling: flag,
    hasPortal: flag,
    canManageCap: flag,
    bySource: z.array(z.object({ source: str, costCents: integer })),
  }),
]);
const returnPath = str.regex(/^\/(?!\/)/).describe("Same-site path beginning with a single slash.");
const billingReturnBody = body(z.object({
  cancelPath: returnPath.default("/billing").optional(),
  successPath: returnPath.default("/billing/success").optional(),
}), false);
const checkoutSession = z.object({ url, sessionId: str });
const applePurchase = subscriptionStatus => z.discriminatedUnion("kind", [
  z.object({ ok, kind: z.literal("subscription"), status: subscriptionStatus }),
  z.object({ ok, kind: z.literal("consumable"), creditCents: integer, prepaidCreditCents: integer }),
]);
const signedPayload = str.regex(/\S/).describe("Opaque Apple-signed JWS.");

const bankImport = z.object({
  id: str, institutionName: str, ok: flag, status: str,
  coalesced: flag.optional(), flagged: count.optional(),
  added: count.optional(), modified: count.optional(), removed: count.optional(),
  refreshed: flag.optional(), refreshSkipped: str.nullable().optional(), error: str.optional(),
});
const financeSync = z.object({
  itemCount: count, okCount: count, failCount: count, pendingCount: count,
  results: z.array(bankImport),
});
const financeUser = z.union([
  z.object({
    userId: str, ok: flag, runId: str, insightId: str, error: str.optional(),
    sync: financeSync.extend({ skipped: z.literal(false) }),
    dedupe: z.object({ checked: count, collapsedCount: count, flaggedCount: count }),
    categorize: z.object({ inboxCount: count, appliedCount: count, insightId: str }),
    billDetect: z.object({ checked: count, suggestedCount: count, clusterCount: count }),
    billMatch: z.object({
      checked: count, matchedCount: count,
      matches: z.array(z.object({ transactionId: str, billId: str })),
    }),
    transfers: z.object({ checked: count, pairedCount: count, flaggedCount: count, pairIds: z.array(str) }),
    reconcile: z.object({
      checked: count, clearedCount: z.literal(0), skipped: count, insightId: str,
      varianceInsights: z.array(z.unknown()).max(0),
    }),
  }),
  z.object({ userId: str, ok: z.literal(false), sync: financeSync.optional(), error: str }),
]);
const financeBatch = z.object({ users: count, results: z.array(financeUser) });

const diagnosticsOptions = z.object({
  shareDiagnostics: flag,
  shareAiTraces: flag.describe("Share future model inputs, outputs, and usage with PostHog AI Observability. Independent of other diagnostics settings; off by default."),
  includeConversationContent: flag,
  privateDailyReview: flag,
});
const diagnosticsSettings = diagnosticsOptions.extend({ excludedChatIds: z.array(str) });

const capabilityKind = z.enum(["skill", "product", "service"]);
const capabilityStatus = z.enum(["active", "exploring", "archived"]);
const capability = z.object({
  id: str, name: str, kind: capabilityKind, summary: str,
  audience: str.nullable(), proof: str.nullable(), status: capabilityStatus,
  projectId: str.nullable(), notes: str.nullable(), createdAt: dateTime, updatedAt: dateTime,
});
const trimmedField = (max, required = false) => (required ? str.regex(/\S/) : str)
  .describe(`Maximum ${max} characters after trimming.`);
const optionalCapabilityFields = {
  audience: trimmedField(400).nullish(),
  proof: trimmedField(1000).nullish(),
  status: capabilityStatus.nullish(),
  projectId: str.nullish(),
  notes: trimmedField(2000).nullish(),
};
const capabilityMutation = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("save"), id: id.optional(), kind: capabilityKind,
    name: trimmedField(120, true), summary: trimmedField(400, true),
    ...optionalCapabilityFields,
  }),
  z.object({
    op: z.literal("update"), id, kind: capabilityKind.nullish(),
    name: trimmedField(120, true).nullish(), summary: trimmedField(400, true).nullish(),
    ...optionalCapabilityFields,
  }),
  z.object({ op: z.literal("archive"), id }),
]);

const spend = { totalUsd: number, totalCents: integer };
const usageBreakdown = z.object({
  label: str, costUsd: number, costMicros: integer, costCents: integer, eventCount: count,
  unitUsd: number.nullable(), rateLabel: str,
});
const usageSources = z.array(usageBreakdown.extend({
  source: str, provider: str, pricingNote: str, subgroups: z.array(usageBreakdown),
}));
const usageModelTotals = z.object({
  modelCalls: count, inputTokens: number, outputTokens: number,
  cacheReadTokens: number, cacheWriteTokens: number,
  costUsd: number.nullable().describe("Null when no counted call reported cost."),
});
const usagePresets = z.enum(["cycle", "7d", "30d", "all"]);
const usageSummary = z.object({
  filter: z.object({
    preset: z.enum([...usagePresets.options, "period", "range"]),
    periodStart: dateTime.nullable(), from: dateTime.nullable(), to: dateTime.nullable(), label: str,
  }),
  currentPeriod: z.object({ start: dateTime, end: dateTime }),
  periods: z.array(z.object({
    periodStart: dateTime, periodEnd: dateTime.nullable(), totalCents: integer,
  })),
  ...spend,
  today: z.object({ start: dateTime, ...spend }),
  bySource: usageSources,
  ledger: z.object({ ...spend, bySource: usageSources }),
  models: z.object({
    totals: usageModelTotals, turns: count,
    byDay: z.array(usageModelTotals.extend({ day: z.iso.date() })),
    byModel: z.array(usageModelTotals.extend({ label: str })),
  }),
});

function registerDiscoveryAndWeb(add) {
  add(tags.platform, {
    method: "get", path: "/.well-known/apple-app-site-association",
    summary: "Discover Apple Universal Links and shared credentials",
    description: "Public on the web deployment. Without an Apple team ID the app association arrays are empty.",
    responses: {
      200: {
        ...json("Apple App Site Association document.", z.object({
          applinks: z.object({
            apps: z.array(str).max(0),
            details: z.array(z.object({
              appIDs: z.array(str),
              components: z.array(z.object({ "/": str, comment: str })),
            })),
          }),
          webcredentials: z.object({ apps: z.array(str) }),
        })),
        headers: cacheForHour,
      },
    },
  });
  add(tags.platform, {
    method: "get", path: "/.well-known/assetlinks.json",
    summary: "Discover Android Digital Asset Links",
    description: "Public on the web deployment. Returns an empty array when no Android signing certificate fingerprints are configured.",
    responses: {
      200: {
        ...json("Android credential association statements.", z.array(z.object({
          relation: z.array(z.literal("delegate_permission/common.get_login_creds")),
          target: z.object({
            namespace: z.literal("android_app"), package_name: str, sha256_cert_fingerprints: z.array(str),
          }),
        }))),
        headers: cacheForHour,
      },
    },
  });
  add(tags.web, {
    method: "get", path: "/brand/download/{asset}",
    summary: "Download a Pearl brand asset",
    description: "Public SVG attachment served by the web deployment.",
    request: { params: z.object({ asset: z.enum(["symbol.svg", "wordmark.svg", "lockup.svg"]) }) },
    responses: {
      200: {
        ...text("SVG asset.", "image/svg+xml"),
        headers: {
          ...cacheForHour,
          "Content-Disposition": {
            description: "Attachment with the corresponding Pearl asset filename.",
            schema: { type: "string" },
          },
        },
      },
      404: text("Unknown asset."),
    },
  });
  add(tags.web, {
    method: "get", path: "/verify-email",
    summary: "Route a browser email verification link",
    description: "Public web and Universal Link entry point; Better Auth validates the token at the redirect destination.",
    request: { query: z.object({ token: str.optional().describe("Opaque token from the email verification link.") }) },
    responses: {
      307: redirect("Redirects to /api/auth/verify-email with the token and a same-origin completion callback. A missing or blank token redirects to /?emailVerification=missing."),
    },
  });
}

function registerProviderCallbacks(add) {
  const workflowError = message => json(message, z.object({ ok: z.literal(false), error: z.literal(message) }));
  for (const method of ["delete", "get", "patch", "post", "put"]) {
    add(tags.provider, {
      method, path: "/.well-known/workflow/v1/webhook/{token}",
      summary: "Deliver a callback to a waiting eve workflow",
      description: "Registered on the eve service, outside the standard transport mount exposed by Pearl’s Next.js host. Use the callback URL issued for the pending workflow: its opaque path token is the credential, not a Pearl session. The method, query, headers and body are passed through to the waiting workflow; do not assume a shared callback payload format.",
      request: {
        params: z.object({ token: id.describe("Opaque callback credential issued for the pending workflow.") }),
        ...(method !== "get" && {
          body: { required: false, content: { "*/*": { schema: {} } } },
        }),
      },
      responses: {
        202: { description: "Resumption accepted; the default response has no body. A workflow can replace this response." },
        400: workflowError("Missing webhook token."),
        404: workflowError("Webhook not pending."),
        default: {
          description: "An authored workflow can supply its own status, headers and body. Other runtime failures are handled by the eve host.",
          content: { "*/*": { schema: {} } },
        },
      },
    });
  }
  add(tags.internal, {
    method: "post", path: "/internal/custom-agent-routine/health",
    summary: "Check registration of the custom-agent routine channel",
    description: "Unauthenticated health stub on the eve service; the Next.js host does not explicitly publish it. It does not dispatch routines or check their execution.",
    responses: { 200: json("Health stub responded.", okBody) },
  });
  add(tags.provider, {
    method: "post", path: "/api/billing/apple/notifications",
    summary: "Receive App Store Server Notifications V2",
    description: "App Store Connect server-to-server callback on Apple-configured deployments. The required JSON signedPayload is the provider credential; Pearl verifies its Apple signature and any nested signed transaction data it uses. No Pearl session or signature header is expected.",
    request: { body: body(z.object({ signedPayload: signedPayload.describe("Required Apple-signed notification JWS used to authenticate delivery.") })) },
    responses: {
      200: json("Verified notification acknowledged; test and inapplicable notifications may be ignored.", okBody),
      400: error("Missing payload, invalid JSON or Apple signature, unsupported configuration, or notification processing failure."),
    },
  });
  add(tags.provider, {
    method: "post", path: "/api/billing/webhook",
    security: [{ stripeWebhookSignature: [] }],
    summary: "Receive a signed Stripe event",
    description: "Stripe-only callback on Stripe-configured deployments. Preserve the exact request body for verification and send Stripe’s signature header. No Pearl session is used.",
    request: {
      body: body(z.looseObject({
        id, object: z.literal("event"), type: id,
        data: z.looseObject({ object: z.looseObject({}) }),
      })),
    },
    responses: {
      200: json("Event acknowledged, including unhandled event types.", z.object({ received })),
      400: error("Missing signature or failed Stripe event verification."),
      500: error("Verified event processing failed."),
      503: error("Stripe is not configured."),
    },
  });
  const parallelMetadata = z.looseObject({ userId: str.optional(), label: str.optional() });
  add(tags.provider, {
    method: "post", path: "/api/webhooks/parallel",
    security: [{ parallelWebhookSignature: [] }, { parallelLegacyWebhookSignature: [] }],
    summary: "Receive a signed Parallel monitor event",
    description: "Parallel-only callback on configured deployments. Preserve the exact request body and provider-supplied headers. A valid webhook-signature or x-parallel-signature is required (webhook-signature takes precedence when present). Standard Webhooks verification also requires webhook-id and webhook-timestamp; signatures over only the body do not require them.",
    request: {
      headers: z.object({
        "webhook-id": id.optional().describe("Provider delivery ID; required for a Standard Webhooks signature."),
        "webhook-timestamp": id.optional().describe("Provider delivery timestamp; required for a Standard Webhooks signature."),
      }),
      body: body(z.looseObject({
        type: str.optional(), monitor_id: str.optional(), metadata: parallelMetadata.optional(),
        data: z.looseObject({
          monitor_id: str.optional(), metadata: parallelMetadata.optional(), summary: str.optional(), result: str.optional(),
        }).optional(),
      })),
    },
    responses: {
      200: json("Event acknowledged; acknowledgment does not guarantee an alert was sent.", z.object({
        ok, received: str, monitorId: str.nullable(),
      })),
      400: error("Signed request body is not valid JSON."),
      401: error("Missing or invalid provider signature."),
      503: error("Parallel webhook is not configured."),
    },
  });
  add(tags.provider, {
    method: "post", path: "/api/webhooks/resend",
    security: [{ resendWebhookSignature: [] }],
    summary: "Receive a signed Resend event",
    description: "Resend-only callback on configured deployments. Preserve the exact signed JSON request body and send all Svix delivery headers. The handler recognizes email.received and inbox.email.received for support acknowledgments.",
    request: {
      headers: z.object({
        "svix-id": id.describe("Provider delivery ID."),
        "svix-timestamp": id.describe("Provider delivery timestamp."),
      }),
      body: body(z.looseObject({
        type: str,
        created_at: str.optional(),
        data: z.looseObject({
          email_id: str.optional(), from: str.optional(), subject: str.optional(),
          email: z.looseObject({ from: str, subject: str.optional() }).nullable().optional(),
        }),
      })),
    },
    responses: {
      200: json("Event acknowledged with a support-processing disposition.", z.object({
        received, result: z.enum(["ignored", "duplicate", "acknowledged"]),
      })),
      400: error("Missing delivery header or failed signature verification."),
      500: error("Verified event processing failed."),
      503: error("Resend webhook is not configured."),
    },
  });
}

function registerCron(add) {
  const cron = (name, methods, summary, description, responses) => {
    for (const method of methods) {
      add(tags.job, {
        method, path: `/api/cron/${name}`, summary,
        security: [{ schedulerBearer: [] }],
        description: `${description} Scheduled in production by Vercel. Requires the scheduler credential in the Authorization bearer header; a Pearl session does not authorize the job.`,
        responses: {
          ...responses,
          401: error("Missing or invalid scheduler credential, or scheduler credential not configured."),
          500: error("Job failed."),
        },
      });
    }
  };
  const both = ["get", "post"];
  cron("billing-reconcile", both, "Reconcile pending billing work",
    "Replays pending usage ingest and reconciles stale open-sandbox metering records.", {
      200: json("Reconciliation counts.", z.object({
        ok, ingest: z.object({ pending: count, ingested: count, skipped: count }), sandboxes: z.object({ closed: count }),
      })),
    });
  cron("chat-presence", ["get"], "Drain pending chat presence updates",
    "Processes the presence outbox and removes stale chat preparations.", {
      200: json("Number of outbox entries handled (not a device-delivery count).", z.object({ delivered: count })),
    });
  cron("data-retention", both, "Prune append-only chat and file history",
    "Deletes chat events and file revisions outside their retained windows.", {
      200: json("Pruning counts.", z.object({ ok, pruned: z.object({ eventsDeleted: count, revisionsDeleted: count }) })),
    });
  cron("diagnostics-daily-review", ["get"], "Prepare private daily diagnostics reviews",
    "Writes daily reviews for opted-in users.", {
      200: json("Review counts.", z.object({ reviewedUsers: count, created: count })),
    });
  cron("finance-daily", both, "Sync linked banks and run daily bookkeeping",
    "Reports pending bank work and per-user failures separately. A job without a retryable error can still have ok:false.", {
      200: json("No linked users, or a batch without retryable errors.", z.union([
        z.object({ ok, users: z.literal(0), results: z.array(z.unknown()).max(0) }),
        financeBatch.extend({ ok: flag, retryable: z.literal(false) }),
      ])),
      503: json("Retryable failure; results may include committed work.", financeBatch.extend({
        ok: z.literal(false), retryable: ok,
      })),
    });
  cron("lists-daily", both, "Spawn due lists and routines",
    "Processes scheduled list and routine occurrences for users.", {
      200: json("Scheduling counts.", z.object({ ok, users: count, lists: count, created: count, skipped: count })),
    });
}

function registerBilling(add) {
  const billing = operation => add(tags.billing, { security: signedIn, ...operation });
  billing({
    method: "get", path: "/api/billing/status",
    summary: "Read account billing and access status",
    description: "Requires database-backed sign-in. When billing is disabled, returns a smaller enabled:false result. The enabled result uses Cache-Control: no-store.",
    responses: {
      200: {
        ...json("Billing access, plan and usage totals.", billingStatus),
        headers: {
          "Cache-Control": { schema: { type: "string", const: "no-store" }, description: "Present when billing is enabled." },
        },
      },
      401: notSignedIn,
    },
  });
  billing({
    method: "post", path: "/api/billing/cap",
    summary: "Update the account usage cap",
    description: "Requires active billing configuration, a non-exempt viewer and a Stripe customer. A numeric string is converted to a number; fractional cents are rounded down.",
    request: { body: body(z.object({
      usageCapCents: z.union([number.min(0).max(100_000_000), str.describe("String coerced to a number in the same range.")]),
    })) },
    responses: {
      200: json("Updated access and spend cap.", z.object({
        usageCapCents: integer.nullable(), spentCents: integer, allowed: flag, reason: billingReason,
      })),
      400: error("Billing is disabled, the account is exempt or has no Stripe customer, or the cap is outside the accepted range."),
      401: notSignedIn,
      429: rateLimited,
      500: error("Could not update the cap, including malformed JSON."),
    },
  });
  billing({
    method: "post", path: "/api/billing/checkout",
    summary: "Create a Stripe subscription checkout session",
    description: "Available to eligible signed-in accounts on billing-enabled deployments with Stripe configured. Returns a URL to open; it does not redirect the caller or grant access immediately.",
    request: {
      headers: z.object({
        "x-posthog-session-id": str.optional().describe("Optional product analytics session correlation; not authentication."),
      }),
      body: billingReturnBody,
    },
    responses: {
      200: json("Checkout URL and Stripe session ID.", checkoutSession),
      400: json("Billing disabled, exempt account, or active subscription.", z.object({
        error: str, status: z.literal("active").optional(),
      })),
      401: notSignedIn,
      404: error("User record not found."),
      429: rateLimited,
      500: error("Could not start checkout."),
      503: error("Billing provider is not configured."),
    },
  });
  billing({
    method: "post", path: "/api/billing/packs",
    summary: "Create a Stripe Checkout session for a usage credit pack",
    description: "Requires an active paid plan. Sells the same $10, $25, and $50 prepaid packs as StoreKit. Does not create a subscription or change an Apple base plan.",
    request: {
      body: body(z.object({
        lookupKey: z.enum(["pearl_usage_10", "pearl_usage_25", "pearl_usage_50"]).optional(),
        pack: z.enum(["pearl_usage_10", "pearl_usage_25", "pearl_usage_50"]).optional(),
        cancelPath: returnPath.default("/billing").optional(),
        successPath: returnPath.default("/billing/success").optional(),
      }), false),
    },
    responses: {
      200: json("Checkout URL and Stripe session ID.", checkoutSession),
      400: error("Billing is disabled, the account is exempt or unpaid, or the pack is unknown."),
      401: notSignedIn,
      404: error("User record not found."),
      429: rateLimited,
      500: error("Could not start pack checkout."),
      503: error("Usage packs are not configured."),
    },
  });
  billing({
    method: "post", path: "/api/billing/extended-usage",
    summary: "Create a Stripe setup session for extended usage",
    description: "Web billing flow for eligible subscribers on Stripe-configured deployments; does not create a Stripe subscription. Returns a URL to open.",
    request: { body: billingReturnBody },
    responses: {
      200: json("Setup URL and Stripe session ID.", checkoutSession),
      400: error("Billing is disabled, the account is exempt, the subscription is ineligible (including Apple sandbox), or automatic usage billing is already enabled."),
      401: notSignedIn,
      404: error("User record not found."),
      429: rateLimited,
      500: error("Could not start extended usage billing."),
      503: error("Billing provider is not configured."),
    },
  });
  billing({
    method: "post", path: "/api/billing/portal",
    summary: "Create a Stripe customer portal session",
    description: "Requires billing to be enabled and a non-exempt account with a Stripe customer. Returns a URL, not an HTTP redirect; Stripe returns the customer to /settings/usage.",
    responses: {
      200: json("Stripe customer portal URL.", z.object({ url })),
      400: error("Billing is disabled, or the account is exempt or has no Stripe customer."),
      401: notSignedIn,
      429: rateLimited,
      500: error("Could not open the billing portal."),
    },
  });
  billing({
    method: "post", path: "/api/billing/apple/verify",
    summary: "Verify and apply a StoreKit purchase",
    description: "Authenticated billing flow on Apple-configured deployments. Supply Apple's signed transaction as signedTransaction (preferred) or jws. A string signedTransaction takes precedence; Xcode StoreKit Testing signatures are not accepted.",
    request: { body: body(z.union([
      z.object({ signedTransaction: signedPayload, jws: str.optional() }),
      z.object({ jws: signedPayload }).openapi({
        not: { properties: { signedTransaction: { type: "string" } }, required: ["signedTransaction"] },
      }),
    ])) },
    responses: {
      200: json("Applied subscription status or usage credit.", applePurchase(str)),
      400: error("Billing is disabled, the transaction is malformed, invalid or unsupported, or it could not be applied."),
      401: notSignedIn,
      429: rateLimited,
    },
  });
}

function registerAccountData(add) {
  const bearerOnly = [{ pearlBearer: [] }];
  const privateDesktop = (response, headers) => ({
    ...response,
    headers: {
      "Cache-Control": { schema: { type: "string", const: "private, no-store" } },
      "X-Content-Type-Options": { schema: { type: "string", const: "nosniff" } },
      ...headers,
    },
  });
  const retryAfter = (description, schema = { type: "integer", minimum: 0 }) => ({
    "Retry-After": { description, schema },
  });
  const codeSessionId = str.regex(/^[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$/);
  const desktopModelKey = z.enum(["auto", ...Object.keys(CLIENT_MODEL_KEYS)]);
  add(tags.platform, {
    method: "get", path: "/api/desktop-sync",
    security: signedIn,
    summary: "Read a desktop offline snapshot page",
    description: "Requires a Bearer session. Optional cursor continues a previous snapshot. Cache-Control is private, no-store.",
    request: { query: z.object({ cursor: str.optional() }) },
    responses: {
      200: json("Snapshot page.", z.object({}).passthrough()),
      401: error("Sign in to sync Pearl data."),
      410: error("Offline cursor expired or content changed."),
      503: error("Could not assemble the offline snapshot."),
    },
  });
  add(tags.platform, {
    method: "post", path: "/api/desktop-sync",
    security: signedIn,
    summary: "Apply desktop offline memory mutations",
    description: "Requires a Bearer session and a JSON mutation batch of at most 128 KiB.",
    request: { body: body(z.object({ operations: z.array(z.unknown()) })) },
    responses: {
      200: json("Mutation outcomes.", z.object({ outcomes: z.array(z.unknown()) })),
      400: error("The mutation batch is missing, invalid, or too large."),
      401: error("Sign in to sync Pearl data."),
      413: error("The offline mutation batch is too large."),
      503: error("Could not sync offline edits."),
    },
  });
  add(tags.platform, {
    method: "get", path: "/api/desktop-sync/blob",
    security: signedIn,
    summary: "Download a desktop offline file revision",
    description: "Requires a Bearer session plus file id and 64-character revision query parameters.",
    request: { query: z.object({ id: str, revision: str }) },
    responses: {
      200: { description: "File bytes.", content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } },
      400: error("An offline file ID and revision are required."),
      401: error("Sign in to sync Pearl data."),
      404: error("This file revision is unavailable."),
      503: error("Could not read the offline file."),
    },
  });
  add(tags.platform, {
    method: "post", path: "/api/desktop-sync/artifacts/inventory",
    security: bearerOnly,
    summary: "Advance the desktop file inventory",
    description: "Advances one bounded step for the signed-in account. No request body or cursor is needed; progress is stored on the server. It is safe to retry after an interrupted request. Poll again after Retry-After until the inventory is ready.",
    responses: {
      200: privateDesktop(json("Inventory is ready.", z.object({ ready: ok, busy: z.literal(false) }))),
      202: privateDesktop(json("Inventory is not yet ready.", z.object({
        ready: z.literal(false), busy: flag.describe("True if this request could not advance the inventory, such as when another request holds the lease."),
      })), retryAfter("Wait 5 seconds if busy, otherwise 2 seconds.", { type: "integer", enum: [2, 5] })),
      401: privateDesktop(error("A signed-in, non-anonymous Pearl account bearer is required.")),
      429: privateDesktop(error("Too many inventory requests (30 per account per minute)."), retryAfter("Seconds until retry.")),
      503: privateDesktop(error("Offline sync storage is unavailable or the inventory step failed."),
        retryAfter("Set to 15 seconds when an inventory step fails; absent when storage is unavailable.", { type: "integer", const: 15 })),
    },
  });
  add(tags.platform, {
    method: "post", path: "/api/desktop-inference/grants",
    security: bearerOnly,
    summary: "Issue a hosted inference grant for a This Mac Code session",
    description: "Uses the account bearer, not browser cookies. The grant is bound to the current login, Code session, Pearl origin, and requested model. Reissuing for the same account, origin, and Code session replaces the previous grant.",
    request: { body: body(z.object({
      sessionID: codeSessionId,
      model: desktopModelKey.describe(`Use a Pearl model key, not a provider ID. \`auto\` uses ${DEFAULT_CLIENT_MODEL_KEY}.`),
    })) },
    responses: {
      200: privateDesktop(json("Inference grant for use with PearlRun authorization and the x-pearl-code-session header.", z.object({
        token: str.regex(/^[A-Za-z0-9_-]{43}$/),
        sessionID: codeSessionId,
        model: desktopModelKey.describe("The originally requested model key, including auto."),
        expiresAt: number.describe("Unix epoch seconds, possibly fractional. Expires within 15 minutes or at login expiry, whichever is sooner."),
      }))),
      400: privateDesktop(error("A Code session ID and supported Pearl model are required.")),
      401: privateDesktop(error("A current login for a signed-in, non-anonymous Pearl account is required.")),
      429: privateDesktop(error("Too many grant requests (20 per account per minute)."), retryAfter("Seconds until retry.")),
      503: privateDesktop(error("Pearl inference is unavailable.")),
    },
  });
  add(tags.platform, {
    method: "delete", path: "/api/desktop-inference/grants",
    security: [{ pearlDesktopRunGrant: [] }],
    summary: "Revoke a This Mac hosted inference grant",
    description: "Send Authorization: PearlRun <token> and the original Code session ID to the issuing origin. No account bearer or request body is needed. A well-formed request also returns 204 if the grant was already revoked, replaced, or not found.",
    request: { headers: z.object({ "x-pearl-code-session": codeSessionId }) },
    responses: {
      204: privateDesktop({ description: "No content." }),
      401: privateDesktop(json("Grant credentials are missing or malformed.", z.object({
        error: z.object({ code: z.literal("desktop_grant_invalid"), message: str }),
      }))),
    },
  });
  add(tags.platform, {
    method: "post", path: "/api/desktop-inference/chat/completions",
    security: signedIn,
    summary: "Stream a hosted model completion for This Mac",
    description: "Requires a Bearer session. Forwards an allowlisted chat completions body to the AI Gateway and bills the signed-in account. The Mac keeps the agent loop and tools local.",
    request: { body: body(z.object({
      model: str.optional(),
      messages: z.array(z.unknown()),
      stream: z.boolean().optional(),
    }).passthrough()) },
    responses: {
      200: { description: "OpenAI-compatible completion stream.", content: { "text/event-stream": { schema: { type: "string" } } } },
      400: error("A chat completions body is required, or the model is unknown."),
      401: error("Sign in to use Pearl models on This Mac."),
      402: error("Billing required."),
      429: rateLimited,
      503: error("Pearl inference is unavailable."),
    },
  });
  for (const method of ["get", "post"]) {
    const update = method === "post";
    add(tags.settings, {
      method, path: "/api/diagnostics-settings",
      security: signedIn,
      summary: update ? "Update diagnostics preferences" : "Read diagnostics preferences",
      description: update
        ? "Requires database-backed sign-in and a personal account to change AI trace sharing. Omitted preferences are kept; conversation content sharing is cleared whenever general diagnostics sharing is off. The separate AI trace opt-in is unaffected. This operation does not edit excluded chat IDs."
        : "Requires database-backed sign-in. Returns stored sharing and private review preferences and excluded chat IDs.",
      ...(update && { request: { body: body(diagnosticsOptions.partial()) } }),
      responses: {
        200: json("Effective diagnostics preferences.", diagnosticsSettings),
        ...(update && {
          400: error("Invalid JSON body or a supplied preference is not a boolean."),
          403: error("AI trace sharing requires a personal account."),
        }),
        401: notSignedIn,
      },
    });
  }
  add(tags.capabilities, {
    method: "get", path: "/api/capabilities",
    security: signedIn,
    summary: "List the viewer’s capability catalog",
    description: "Requires database-backed sign-in. Active and exploring capabilities are included by default.",
    request: { query: z.object({ includeArchived: str.optional().describe('Only the value "1" includes archived capabilities.') }) },
    responses: {
      200: json("Capabilities ordered by name.", z.object({ capabilities: z.array(capability) })),
      401: notSignedIn,
    },
  });
  add(tags.capabilities, {
    method: "post", path: "/api/capabilities",
    security: signedIn,
    summary: "Save, update or archive a capability",
    description: "Requires database-backed sign-in. Save writes by ID when supplied, otherwise matches the viewer’s existing name case-insensitively or creates a row. Updates keep omitted fields; null clears nullable metadata fields. An unrecognized enum value is ignored except that save requires a valid kind.",
    request: { body: body(capabilityMutation) },
    responses: {
      200: json("Saved capability.", z.object({ capability })),
      400: error("Invalid JSON, operation, required field or text length."),
      401: notSignedIn,
      500: error("Mutation failed, including unknown capability/project or conflicting name where applicable."),
    },
  });
  add(tags.usage, {
    method: "get", path: "/api/usage",
    security: signedIn,
    summary: "Read ledger and model usage for the viewer",
    description: "Requires database-backed sign-in. A valid from/to range takes precedence over periodStart, then preset (defaults to the current billing cycle). from is inclusive and to exclusive; invalid dates are ignored. Model usage comes from recorded chat events and is separate from billing ledger totals.",
    request: { query: z.object({
      preset: usagePresets.optional(),
      periodStart: str.optional().describe("Billing period start as an ISO date or timestamp."),
      from: str.optional().describe("Inclusive ISO date or timestamp."),
      to: str.optional().describe("Exclusive ISO date or timestamp."),
    }) },
    responses: {
      200: json("Windowed ledger and model totals, source breakdowns, and UTC usage for today.", usageSummary),
      401: notSignedIn,
    },
  });
}

const evalDates = { startedAt: str.optional(), completedAt: str.optional() };
const evalEntry = z.object({ id: str, verdict: str, status: str.optional(), ...evalDates });
const evalRun = z.object({
  id: str, ...evalDates, passed: count, failed: count, scored: count, skipped: count, errored: count,
  totalEvals: count, evals: z.array(evalEntry),
});
const toolNameAndStatus = { name: str, status: str.optional() };
const evalDetail = z.object({
  id: str, runId: str, verdict: str, ...evalDates,
  assertions: z.array(z.object({
    name: str, score: number, severity: str, threshold: number, passed: flag,
    errored: flag.optional(), key: str.optional(), message: str.optional(),
    metadata: z.record(str, z.unknown()).optional(),
  })),
  reply: str,
  toolCalls: z.array(z.object({
    ...toolNameAndStatus, turnIndex: count.optional(), input: z.unknown().optional(), output: z.unknown().optional(),
  })),
  skillLoads: z.array(z.object({ skill: str, turnIndex: count.optional() })),
  turns: z.array(z.object({
    turnId: str, userText: str, replyText: str, tools: z.array(z.object(toolNameAndStatus)), skills: z.array(str),
  })),
  usage: z.unknown().optional(),
  models: z.unknown().optional(),
});
const catalogAssertion = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("judge"), label: str.optional(), threshold: number.optional(), instructions: str }),
  z.object({ kind: z.literal("gate"), name: str }),
  z.object({ kind: z.literal("check"), detail: str }),
]);
const catalogTurn = z.object({
  index: count, prompt: str, fixtureNames: z.array(str), assertions: z.array(catalogAssertion),
});
const catalogFixtures = z.array(z.object({
  name: str, source: str, kind: z.enum(["record", "text"]),
  fields: z.record(str, str).optional(), text: str.optional(),
}));
const catalogSuites = z.array(z.object({
  id: str, title: str, blurb: str, agent: str, fixtures: catalogFixtures,
  evals: z.array(z.object({
    id: str, suite: str, name: str, file: str, description: str, tags: z.array(str), timeoutMs: number.optional(),
    assertions: z.array(catalogAssertion), prompts: z.array(str), turns: z.array(catalogTurn),
    cases: z.array(z.object({ index: count, label: str, description: str, turns: z.array(catalogTurn) })),
    fixtures: catalogFixtures,
  })),
}));
const catalogAgent = { id: str, label: str, description: str };
const toolCatalog = z.array(z.object({
  ...catalogAgent, coveredToolCount: count, toolCount: count, evalCount: count,
  tools: z.array(z.object({
    name: str, kind: z.enum(["authored", "builtin", "connection", "subagent"]),
    connectionId: str.optional(), origin: str, description: str,
    evals: z.array(z.object({ id: str, suite: str, name: str, description: str, gates: z.array(str) })),
  })),
}));
const metric = number.nullable();
const benchmarkModel = z.object({
  modelKey: str, modelId: str, runId: str,
  scenarios: count, runsPerScenario: count, totalRuns: count,
  passed: count, failed: count, scored: count, errored: count,
  gatePassRate: number, judgePassRate: metric, passAtKRate: number,
  escalationPrecision: metric, escalationRecall: metric, escalationF1: metric,
  falseToolRateOnChat: metric, toolAccuracy: metric,
  ttftTextP50Ms: metric, ttftTextP90Ms: metric, ttftToolP50Ms: metric,
  ttftFirstSignalP50Ms: metric, ttftFirstSignalP90Ms: metric.optional(), totalMsP50: metric, totalMsP90: metric,
  avgModelCallsPerTurn: metric, avgInputTokens: metric, avgOutputTokens: metric,
  avgCostUsd: number, costPer1kTurnsUsd: number, repeatedToolCallRate: number,
  emptyReplyRate: number, repeatGuardTripRate: number, errorRate: number,
  suiteBreakdown: z.record(str, z.object({ passed: count, total: count })).optional(),
});
const benchmarkArm = z.object({
  model: str, arm: str, n: count, answered: count, escalated: count,
  p50TtftTextMs: metric, p90TtftTextMs: metric, p50TtftToolMs: metric,
  p50FirstSignalMs: metric, p90FirstSignalMs: metric, p50TotalMs: metric,
  p90TotalMs: metric, p50TtfbMs: metric, toolRate: number, escalateRate: number, gate: str,
});
const benchmarks = z.array(z.looseObject({
  kind: z.enum(["quick-model-matrix", "quick-http-ttft"]), id: str, createdAt: str,
  suiteFilter: str.nullish(), tagFilter: str.nullish(), judgeModel: str.nullish(),
  profile: str.optional(), networkBudgetMs: number.optional(),
  models: z.array(benchmarkModel).optional(), httpArms: z.array(benchmarkArm).optional(),
}));

function registerDevelopment(add) {
  const development = operation => add(tags.development, operation);
  const localOrigin = str.optional().describe("Origin metadata considered by the local-only request check.");
  const localE2eHeaders = z.object({
    Origin: localOrigin,
    Referer: str.optional().describe("Referer metadata considered by the local-only request check."),
  });
  // The keyless alternative is available only in the permitted local context.
  const e2eSecurity = [{ pearlE2eSecret: [] }, {}];
  const signedInE2eSecurity = [
    ...signedIn.map(session => ({ ...session, pearlE2eSecret: [] })),
    ...signedIn,
  ];
  const e2eDescription = "Opt-in local test helper; unavailable in Vercel production or in a production build. Requires the configured test credential, or a local request context when no credential is configured.";
  const e2eHidden = error("Test helper is disabled or request is not authorized.");
  development({
    method: "post", path: "/api/e2e/apple-iap",
    security: signedInE2eSecurity,
    summary: "Apply an Apple IAP test fixture to the viewer",
    description: `${e2eDescription} Also requires database-backed sign-in.`,
    request: { headers: localE2eHeaders, body: body(z.object({ productId: id })) },
    responses: {
      200: json("Applied test subscription or usage credit.", applePurchase(z.literal("active"))),
      400: error("Missing or unknown product, ineligible test account, or fixture could not be applied."),
      401: notSignedIn,
      404: e2eHidden,
    },
  });
  development({
    method: "post", path: "/api/e2e/email-verification",
    summary: "Read a captured demo email verification token",
    description: "Local demo only, with its own enablement and authorized local request context; unavailable in Vercel production or in a production build. Requires an existing capture that matches the demo email and confirmation code.",
    request: {
      headers: z.object({ Origin: localOrigin }),
      body: body(z.object({ email: id, code: id.describe("Required demo confirmation code that must match the capture for the supplied email.") })),
    },
    responses: {
      200: json("Captured verification token for the test account.", z.object({ token: str, capturedAt: str })),
      400: error("Missing email or code, or no current matching verification capture."),
      404: e2eHidden,
    },
  });
  development({
    method: "post", path: "/api/e2e/exhaust-trial",
    security: e2eSecurity,
    summary: "Apply a trial usage test fixture",
    description: `${e2eDescription} clear removes prior test usage before applying the fixture again; it is not a reset-only action.`,
    request: { headers: localE2eHeaders, body: body(z.object({ email: id, clear: flag.optional() })) },
    responses: {
      200: json("Test usage applied.", z.object({ ok, userId: str, spentCents: integer })),
      400: error("No email or matching user, or fixture could not be applied."),
      404: e2eHidden,
    },
  });
  development({
    method: "get", path: "/api/e2e/reset-url",
    security: e2eSecurity,
    summary: "Read the most recent local password-reset capture",
    description: `${e2eDescription} A supplied email must match the captured test account.`,
    request: { headers: localE2eHeaders, query: z.object({ email: str.optional() }) },
    responses: {
      200: json("Captured reset link for the test account.", z.object({
        email: str, url, token: str.nullable(), capturedAt: str,
      })),
      404: error("Test helper is disabled, request is unauthorized, or there is no matching capture."),
    },
  });
  const enabledQuery = str.optional().describe('Only "1" or "true" enables this mode.');
  development({
    method: "get", path: "/api/dev/evals",
    summary: "Browse local eval and benchmark artifacts",
    description: "Returns 404 in production builds; no Pearl session is checked. Selection priority is benchmarks, tools, catalog, run with id, run alone, then recent runs. An id by itself does not select a detail.",
    request: { query: z.object({
      benchmarks: enabledQuery, tools: enabledQuery, catalog: enabledQuery,
      run: str.optional().describe("Run identifier."),
      id: str.optional().describe("Eval identifier within the selected run."),
    }) },
    responses: {
      200: json("Recent runs, a run or eval detail, benchmarks, or a tools or source catalog.", z.union([
        z.object({ runs: z.array(evalRun) }),
        evalRun,
        evalDetail,
        z.object({ benchmarks }),
        z.object({ agents: toolCatalog }),
        z.object({ agents: z.array(z.object({ ...catalogAgent, suites: catalogSuites })), suites: catalogSuites }),
      ])),
      404: error("Not available, or requested run or eval not found."),
      500: error("Could not read eval artifacts."),
    },
  });
}

export function registerContracts(registry) {
  registry.registerComponent("securitySchemes", "schedulerBearer", {
    type: "http", scheme: "bearer",
    description: "Deployment's configured scheduler credential for Vercel cron jobs; not a Pearl session token.",
  });
  for (const [scheme, name, description] of [
    ["pearlDesktopRunGrant", "Authorization", "Send PearlRun followed by one space and the issued desktop inference grant token, not a Better Auth bearer."],
    ["stripeWebhookSignature", "Stripe-Signature", "Stripe's signature for the exact request body."],
    ["parallelWebhookSignature", "webhook-signature", "Primary Parallel delivery signature."],
    ["parallelLegacyWebhookSignature", "x-parallel-signature", "Alternate Parallel delivery signature, used only when webhook-signature is absent."],
    ["resendWebhookSignature", "svix-signature", "Resend/Svix signature for the exact request body and delivery metadata."],
    ["pearlE2eSecret", "x-pearl-e2e-secret", "Shared credential required when configured for the opt-in local E2E helpers."],
  ]) {
    registry.registerComponent("securitySchemes", scheme, { type: "apiKey", in: "header", name, description });
  }
  const add = (tag, operation) => registry.registerPath({
    tags: [tag],
    // Path and body credentials are described directly on their parameters or schemas.
    security: publicAccess,
    ...operation,
  });
  add(tags.development, {
    method: "get",
    path: "/dev/email-previews/{template}",
    summary: "Preview a local email template",
    description: "Unavailable in production. HTML is the default; set `format=text` for the plain-text version.",
    request: {
      params: z.object({ template: id }),
      query: z.object({ format: str.optional() }),
    },
    responses: {
      200: {
        description: "Rendered email preview.",
        headers: { "Cache-Control": { schema: { type: "string", const: "no-store" } } },
        content: {
          "text/html": { schema: { type: "string" } },
          "text/plain": { schema: { type: "string" } },
        },
      },
      404: text("Unknown template or unavailable in production."),
    },
  });
  registerDiscoveryAndWeb(add);
  registerProviderCallbacks(add);
  registerCron(add);
  registerBilling(add);
  registerAccountData(add);
  registerDevelopment(add);
}
