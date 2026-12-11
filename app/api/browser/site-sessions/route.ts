import { NextResponse } from "next/server";

import {
  listSavedSiteSessions,
  normalizeSiteDomain,
  saveSiteSession,
} from "@/lib/browser/site-sessions";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json({ sites: [] }, { headers: PRIVATE });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in to view saved site logins." },
      { status: 401, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      prefix: "browser-sites",
      key: viewer.id,
      limit: 60,
      windowSeconds: 60,
    });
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
    throw error;
  }

  const sites = await listSavedSiteSessions(viewer.id);
  return NextResponse.json({ sites }, { headers: PRIVATE });
}

export async function POST(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { error: "Site sessions unavailable." },
      { status: 503, headers: PRIVATE },
    );
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in to save site logins." },
      { status: 401, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      prefix: "browser-sites-write",
      key: viewer.id,
      limit: 20,
      windowSeconds: 60,
    });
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
    throw error;
  }

  let body: {
    domain?: string;
    label?: string;
    storageState?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: PRIVATE },
    );
  }

  if (!body.domain || body.storageState == null) {
    return NextResponse.json(
      { error: "domain and storageState are required." },
      { status: 400, headers: PRIVATE },
    );
  }

  try {
    const site = await saveSiteSession({
      userId: viewer.id,
      domain: normalizeSiteDomain(body.domain),
      label: body.label,
      storageState: body.storageState,
    });
    return NextResponse.json({ site }, { headers: PRIVATE });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Could not save session.",
      },
      { status: 400, headers: PRIVATE },
    );
  }
}
