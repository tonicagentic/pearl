import {
  deleteTokenCacheEntry,
  revokeToken,
} from "@vercel/connect";
import { NextResponse } from "next/server";
import {
  connectionConfiguration,
  connectionSubjectForUser,
  isGoogleWorkspaceConnectionId,
  isConnectionId,
} from "@/lib/connections/catalog";
import { connectionTokenParams } from "@/lib/connections/oauth-scopes";
import { checkConnectionStatus } from "@/lib/connections/status";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import { listGoogleAccounts } from "@/lib/google/accounts";

const PRIVATE = { "Cache-Control": "private, no-store" };

/** Revoke this user's Connect grant for one connector and drop the local cache. */
export async function POST(request: Request) {
  const origin = new URL(request.url).origin;
  const browserOrigin = request.headers.get("origin");
  if (browserOrigin && browserOrigin !== origin) {
    return NextResponse.json(
      { error: "Origin not allowed." },
      { status: 403, headers: PRIVATE },
    );
  }
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in required." },
      { status: 401, headers: PRIVATE },
    );
  }
  if (setup.authMode !== "email" && setup.authMode !== "vercel") {
    return NextResponse.json(
      { error: "A personal account is required." },
      { status: 403, headers: PRIVATE },
    );
  }
  const body = (await request.json().catch(() => null)) as {
    id?: unknown;
  } | null;
  if (!isConnectionId(body?.id)) {
    return NextResponse.json(
      { error: "Unknown connection." },
      { status: 400, headers: PRIVATE },
    );
  }
  if (isGoogleWorkspaceConnectionId(body.id)) {
    const accounts = await listGoogleAccounts(viewer.id);
    if (accounts.length > 1) {
      return NextResponse.json(
        {
          error:
            "Choose the Google account to disconnect in Settings → Connections.",
        },
        { status: 409, headers: PRIVATE },
      );
    }
    if (accounts[0]) {
      const { POST: revokeGoogleAccount } = await import(
        "@/app/api/google-accounts/revoke/route"
      );
      return revokeGoogleAccount(
        new Request(
          new URL("/api/google-accounts/revoke", request.url),
          {
            method: "POST",
            headers: request.headers,
            body: JSON.stringify({ accountId: accounts[0].id }),
          },
        ),
      );
    }
  }
  const config = connectionConfiguration(body.id);
  if (!config.connector) {
    return NextResponse.json(
      { error: config.reason },
      { status: 409, headers: PRIVATE },
    );
  }
  const subject = connectionSubjectForUser(viewer.id);
  try {
    await enforceRateLimit({
      key: viewer.id,
      prefix: "connect-revoke",
      limit: 12,
      windowSeconds: 300,
    });
    await revokeToken(config.connector, { subject });
    deleteTokenCacheEntry(config.connector, {
      subject,
      ...connectionTokenParams(body.id),
    });
    return NextResponse.json(
      {
        connection: await checkConnectionStatus(body.id, viewer.id, true),
      },
      { headers: PRIVATE },
    );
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
    return NextResponse.json(
      { error: "Could not disconnect. Try again in a moment." },
      { status: 502, headers: PRIVATE },
    );
  }
}
