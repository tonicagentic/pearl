import { getConnectorMetadata, startAuthorization } from "@vercel/connect";
import { NextResponse } from "next/server";

import { googleWorkspaceConfiguration } from "@/lib/connections/catalog";
import { googleWorkspaceTokenParams } from "@/lib/connections/oauth-scopes";
import {
  createGoogleAccount,
  getGoogleAccountForUser,
} from "@/lib/google/accounts";
import { connectionSubjectForGoogleAccount } from "@/lib/mail/subjects";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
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
    accountId?: unknown;
    deviceCode?: unknown;
    returnToApp?: unknown;
    returnPath?: unknown;
  } | null;
  const config = googleWorkspaceConfiguration();
  if (!config.connector) {
    return NextResponse.json(
      { error: config.reason },
      { status: 409, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      key: viewer.id,
      prefix: "google-accounts-authorize",
      limit: 12,
      windowSeconds: 300,
    });
    await getConnectorMetadata(config.connector);
    const requestedId =
      typeof body?.accountId === "string" && body.accountId.trim()
        ? body.accountId.trim()
        : null;
    const account = requestedId
      ? await getGoogleAccountForUser(viewer.id, requestedId)
      : await createGoogleAccount(viewer.id);
    if (!account) {
      return NextResponse.json(
        { error: "Unknown Google account." },
        { status: 404, headers: PRIVATE },
      );
    }

    const returnToApp = body?.returnToApp === true || body?.deviceCode === true;
    const returnPath = safeReturnPath(body?.returnPath);
    const params = new URLSearchParams({
      id: "gmail",
      googleAccountId: account.id,
      ...(returnPath ? { returnPath } : {}),
    });
    const callbackUrl = returnToApp
      ? `${origin}/connections/mobile-return?${params}`
      : `${origin}/settings/connections/return?${new URLSearchParams({
          connected: "gmail",
          googleAccountId: account.id,
          ...(returnPath ? { returnPath } : {}),
        })}`;
    const challenge = await startAuthorization(
      config.connector,
      {
        subject: connectionSubjectForGoogleAccount(
          account.workspaceSubjectId,
        ),
        ...googleWorkspaceTokenParams(),
      },
      {
        callbackUrl,
        deviceCode: body?.deviceCode === true,
        prompt: "select_account",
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
    return NextResponse.json(
      {
        accountId: account.id,
        url: url.href,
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
    return NextResponse.json(
      { error: "Could not start Google authorization. Try again." },
      { status: 502, headers: PRIVATE },
    );
  }
}
