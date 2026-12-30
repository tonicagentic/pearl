import { NextResponse } from "next/server";

import {
  getBillingAccess,
  getBillingAccount,
  getUserBillingFlags,
  hasActivePlan,
  isBillingActive,
  upsertBillingAccount,
} from "@/lib/billing/accounts";
import {
  getStripeUsagePack,
  isBillingProvidersConfigured,
  isStripeUsagePacksConfigured,
} from "@/lib/billing/config";
import { createUsagePackCheckoutSession } from "@/lib/billing/stripe";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { captureProductEvent } from "@/lib/observability/product-events";
import { getSetupStatus } from "@/lib/setup";

export async function POST(request: Request) {
  try {
    const setup = await getSetupStatus();
    const viewer = await getServerViewer(setup);
    if (!viewer || setup.storageMode !== "database") {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }

    await enforceRateLimit({
      key: viewer.id,
      limit: 10,
      prefix: "billing-packs",
      windowSeconds: 60,
    });

    if (!(await isBillingActive())) {
      return NextResponse.json(
        { error: "Billing is not enabled on this deployment." },
        { status: 400 },
      );
    }

    const flags = await getUserBillingFlags(viewer.id);
    if (!flags) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }
    if (flags.exempt) {
      return NextResponse.json(
        { error: "This account has a free pass and does not need usage packs." },
        { status: 400 },
      );
    }

    if (!isBillingProvidersConfigured() || !isStripeUsagePacksConfigured()) {
      return NextResponse.json(
        { error: "Usage packs are not configured." },
        { status: 503 },
      );
    }

    const account = await getBillingAccount(viewer.id);
    if (!hasActivePlan(account)) {
      return NextResponse.json(
        { error: "An active paid plan is required before buying usage packs." },
        { status: 400 },
      );
    }

    let lookupKey = "";
    let cancelPath = "/billing";
    let successPath = "/billing/success";
    try {
      const body = (await request.json()) as {
        lookupKey?: string;
        pack?: string;
        cancelPath?: string;
        successPath?: string;
      };
      lookupKey =
        (typeof body.lookupKey === "string" && body.lookupKey) ||
        (typeof body.pack === "string" && body.pack) ||
        "";
      if (
        typeof body.cancelPath === "string" &&
        body.cancelPath.startsWith("/") &&
        !body.cancelPath.startsWith("//")
      ) {
        cancelPath = body.cancelPath;
      }
      if (
        typeof body.successPath === "string" &&
        body.successPath.startsWith("/") &&
        !body.successPath.startsWith("//")
      ) {
        successPath = body.successPath;
      }
    } catch {
      // lookup key is required
    }

    if (!getStripeUsagePack(lookupKey)) {
      return NextResponse.json(
        { error: "Unknown usage pack." },
        { status: 400 },
      );
    }

    const access = await getBillingAccess(viewer.id);
    const session = await createUsagePackCheckoutSession({
      userId: viewer.id,
      email: flags.email,
      lookupKey,
      stripeCustomerId: access.stripeCustomerId,
      cancelPath,
      successPath,
    });

    if (!account?.stripeCustomerId) {
      await upsertBillingAccount({
        userId: viewer.id,
        stripeCustomerId: session.stripeCustomerId,
        status: account?.status ?? "active",
        paymentProvider: account?.paymentProvider === "apple" ? "apple" : "stripe",
        appleOriginalTransactionId: account?.appleOriginalTransactionId,
        appleProductId: account?.appleProductId,
        appleEnvironment: account?.appleEnvironment,
      });
    }

    captureProductEvent({
      event: "billing_usage_pack_checkout_started",
      distinctId: viewer.id,
      headers: request.headers,
      properties: { lookupKey },
    });
    return NextResponse.json({ url: session.url, sessionId: session.sessionId });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message },
        {
          status: 429,
          headers: { "Retry-After": String(error.retryAfter) },
        },
      );
    }
    console.error("[billing/packs]", error);
    return NextResponse.json(
      { error: "Could not start pack checkout." },
      { status: 500 },
    );
  }
}
