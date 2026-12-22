import { NextResponse } from "next/server";

import {
  getGoogleAccountForUser,
  listGoogleAccountSummaries,
  updateGoogleAccountNickname,
} from "@/lib/google/accounts";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

async function viewerFor(request: Request) {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup, request.headers);
  return { setup, viewer };
}

export async function GET(request: Request) {
  const { setup, viewer } = await viewerFor(request);
  if (!viewer) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  if (setup.authMode !== "email" && setup.authMode !== "vercel") {
    return NextResponse.json(
      { error: "A personal account is required." },
      { status: 403, headers: PRIVATE },
    );
  }
  try {
    await enforceRateLimit({
      key: viewer.id,
      prefix: "google-accounts-list",
      limit: 30,
      windowSeconds: 300,
    });
    const accounts = await listGoogleAccountSummaries(viewer.id);
    return NextResponse.json({ accounts }, { headers: PRIVATE });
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
      { error: "Could not load Google accounts." },
      { status: 503, headers: PRIVATE },
    );
  }
}

export async function PATCH(request: Request) {
  const origin = new URL(request.url).origin;
  const browserOrigin = request.headers.get("origin");
  if (browserOrigin && browserOrigin !== origin) {
    return NextResponse.json({ error: "Origin not allowed." }, { status: 403 });
  }
  const { setup, viewer } = await viewerFor(request);
  if (!viewer) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  if (setup.authMode !== "email" && setup.authMode !== "vercel") {
    return NextResponse.json(
      { error: "A personal account is required." },
      { status: 403, headers: PRIVATE },
    );
  }
  const body = (await request.json().catch(() => null)) as {
    accountId?: unknown;
    nickname?: unknown;
  } | null;
  if (
    typeof body?.accountId !== "string" ||
    (typeof body.nickname !== "string" && body.nickname !== null)
  ) {
    return NextResponse.json(
      { error: "accountId and nickname are required." },
      { status: 400, headers: PRIVATE },
    );
  }
  const account = await getGoogleAccountForUser(viewer.id, body.accountId);
  if (!account) {
    return NextResponse.json(
      { error: "Unknown Google account." },
      { status: 404, headers: PRIVATE },
    );
  }
  await updateGoogleAccountNickname(viewer.id, account.id, body.nickname);
  const accounts = await listGoogleAccountSummaries(viewer.id);
  return NextResponse.json({ accounts }, { headers: PRIVATE });
}
