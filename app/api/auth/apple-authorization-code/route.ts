import { NextResponse } from "next/server";

import { storeAppleNativeRefreshToken } from "@/lib/auth/apple-tokens";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * After native Sign in with Apple, exchange the short-lived authorization
 * code for a refresh token and store it encrypted for revoke-on-delete.
 */
export async function POST(request: Request) {
  try {
    const setup = await getSetupStatus();
    const viewer = await getServerViewer(setup, request.headers);
    if (!viewer) {
      return NextResponse.json(
        { error: "Sign in required." },
        { status: 401, headers: PRIVATE },
      );
    }

    await enforceRateLimit({
      key: viewer.id,
      prefix: "apple-auth-code",
      limit: 10,
      windowSeconds: 3600,
    });

    const body = (await request.json().catch(() => null)) as {
      authorizationCode?: unknown;
    } | null;
    const authorizationCode =
      typeof body?.authorizationCode === "string"
        ? body.authorizationCode.trim()
        : "";
    if (!authorizationCode) {
      return NextResponse.json(
        { error: "authorizationCode is required." },
        { status: 400, headers: PRIVATE },
      );
    }

    await storeAppleNativeRefreshToken({
      userId: viewer.id,
      authorizationCode,
    });
    return NextResponse.json({ ok: true }, { headers: PRIVATE });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message },
        {
          status: 429,
          headers: { ...PRIVATE, "Retry-After": String(error.retryAfter) },
        },
      );
    }
    console.error("[auth/apple-authorization-code]", error);
    // Soft failure: sign-in already succeeded; revoke-on-delete may be unavailable.
    return NextResponse.json(
      { error: "Could not store Apple authorization." },
      { status: 502, headers: PRIVATE },
    );
  }
}
