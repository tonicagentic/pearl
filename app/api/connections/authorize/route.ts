import { getConnectorMetadata, startAuthorization } from "@vercel/connect";
import { NextResponse } from "next/server";
import {
  connectionConfiguration,
  connectionSubjectForUser,
  isGoogleWorkspaceConnectionId,
  isConnectionId,
} from "@/lib/connections/catalog";
import {
  connectionTokenParams,
  googleWorkspaceTokenParams,
} from "@/lib/connections/oauth-scopes";
import {
  createGoogleAccount,
  listGoogleAccounts,
} from "@/lib/google/accounts";
import type { GoogleAccountRow } from "@/lib/db/schema";
import { connectionSubjectForGoogleAccount } from "@/lib/mail/subjects";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { captureProductEvent } from "@/lib/observability/product-events";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

function safeReturnPath(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const candidate = input.trim();
  if (!candidate.startsWith("/") || candidate.startsWith("//")) return null;
  if (/[\\\r\n]/.test(candidate)) return null;
  try {
    const parsed = new URL(candidate, "https://pearl.local");
    if (parsed.origin !== "https://pearl.local") return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

/** Explicit per-user OAuth start. Connect owns encrypted grants and the OAuth
 * callback; neither this route nor the clients store provider credentials. */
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
    deviceCode?: unknown;
    returnToApp?: unknown;
    returnPath?: unknown;
    desktopScheme?: unknown;
  } | null;
  if (!isConnectionId(body?.id)) {
    return NextResponse.json(
      { error: "Unknown connection." },
      { status: 400, headers: PRIVATE },
    );
  }
  const config = connectionConfiguration(body.id);
  if (!config.connector) {
    return NextResponse.json(
      { error: config.reason },
      { status: 409, headers: PRIVATE },
    );
  }
  try {
    await enforceRateLimit({
      key: viewer.id,
      prefix: "connect-authorize",
      limit: 12,
      windowSeconds: 300,
    });
    // Fail before prompting if the connector is not attached in this environment.
    await getConnectorMetadata(config.connector);
    let googleAccount: GoogleAccountRow | null = null;
    if (isGoogleWorkspaceConnectionId(body.id)) {
      const accounts = await listGoogleAccounts(viewer.id);
      if (accounts.length > 1) {
        return NextResponse.json(
          {
            error:
              "Choose a Google account in Settings → Connections before updating access.",
          },
          { status: 409, headers: PRIVATE },
        );
      }
      googleAccount = accounts[0] ?? (await createGoogleAccount(viewer.id));
    }
    const returnToApp = body.returnToApp === true || body.deviceCode === true;
    const returnPath = safeReturnPath(body.returnPath);
    const callbackUrl = returnToApp
      ? `${origin}/connections/mobile-return?${new URLSearchParams({
        id: body.id,
        ...(returnPath ? { returnPath } : {}),
        ...(body.desktopScheme === "pearl-dev" ? { scheme: "pearl-dev" } : {}),
      }).toString()}`
      : `${origin}/settings/connections/return?${new URLSearchParams({
        connected: body.id,
        ...(returnPath ? { returnPath } : {}),
      }).toString()}`;
    const challenge = await startAuthorization(
      config.connector,
      {
        subject: googleAccount
          ? connectionSubjectForGoogleAccount(
              googleAccount.workspaceSubjectId,
            )
          : connectionSubjectForUser(viewer.id),
        ...(googleAccount
          ? googleWorkspaceTokenParams()
          : connectionTokenParams(body.id)),
      },
      {
        callbackUrl,
        deviceCode: body.deviceCode === true,
        ...(googleAccount ? { prompt: "select_account" } : {}),
      },
    );
    const url = new URL(challenge.url);
    if (
      url.protocol !== "https:" ||
      !url.hostname ||
      url.username ||
      url.password
    ) {
      throw new Error("Connect returned an unsafe authorization URL.");
    }
    captureProductEvent({
      event: "connection_started",
      distinctId: viewer.id,
      properties: { connection: body.id },
      headers: request.headers,
    });
    return NextResponse.json(
      {
        url: url.href,
        ...(googleAccount ? { accountId: googleAccount.id } : {}),
        ...(challenge.deviceCode ? { userCode: challenge.deviceCode } : {}),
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
    captureProductEvent({
      event: "connection_failed",
      distinctId: viewer.id,
      properties: { connection: body.id },
      headers: request.headers,
    });
    // Connect errors can contain vendor tokens or IDs. Never reflect them to clients.
    return NextResponse.json(
      {
        error:
          "Could not start authorization. Check connector setup and try again.",
      },
      { status: 502, headers: PRIVATE },
    );
  }
}
