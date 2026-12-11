import { NextResponse } from "next/server";

import {
  isActivityCategory,
  listUserActivity,
  type ActivityCategory,
} from "@/lib/activity/log";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { items: [], storageMode: setupStatus.storageMode },
      { headers: PRIVATE },
    );
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in to view activity." },
      { status: 401, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      prefix: "activity",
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
  const rawCategory = searchParams.get("category");
  const category: ActivityCategory | "all" = isActivityCategory(rawCategory)
    ? rawCategory
    : "all";
  const rawLimit = Number(searchParams.get("limit") ?? "60");
  const limit = Number.isFinite(rawLimit) ? rawLimit : 60;

  const items = await listUserActivity(viewer.id, { category, limit });
  return NextResponse.json(
    { items, storageMode: setupStatus.storageMode },
    { headers: PRIVATE },
  );
}
