import { NextResponse } from "next/server";

import { e2eRequestAuthorized, grantE2eAppleIap } from "@/lib/e2e/helpers";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

/**
 * Local Maestro only — grant an Apple subscription or usage pack without
 * StoreKit when the simulator has no Xcode StoreKit Testing session.
 */
export async function POST(request: Request) {
  if (!e2eRequestAuthorized(request)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  try {
    const setup = await getSetupStatus();
    const viewer = await getServerViewer(setup);
    if (!viewer || setup.storageMode !== "database") {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as {
      productId?: string;
    } | null;
    const productId = body?.productId?.trim();
    if (!productId) {
      return NextResponse.json(
        { error: "productId is required." },
        { status: 400 },
      );
    }

    const result = await grantE2eAppleIap({
      userId: viewer.id,
      productId,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Could not grant Apple IAP.",
      },
      { status: 400 },
    );
  }
}
