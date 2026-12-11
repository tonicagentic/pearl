import { NextResponse } from "next/server";

import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { searchUserWorkspace } from "@/lib/search/global-search";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json({ results: [] }, { headers: PRIVATE });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in to search your workspace." },
      { status: 401, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      prefix: "global-search",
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

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  if (!q) {
    return NextResponse.json({ results: [] }, { headers: PRIVATE });
  }

  const rawLimit = Number(searchParams.get("limit") ?? "30");
  const limit = Number.isFinite(rawLimit) ? rawLimit : 30;
  const results = await searchUserWorkspace(viewer.id, q, { limit });

  return NextResponse.json({ results }, { headers: PRIVATE });
}
