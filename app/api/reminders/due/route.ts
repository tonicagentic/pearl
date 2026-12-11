import { NextResponse } from "next/server";

import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { listDueReminders } from "@/lib/reminders/due-reminders";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { today: new Date().toISOString().slice(0, 10), counts: { overdue: 0, today: 0, upcoming: 0 }, items: [] },
      { headers: PRIVATE },
    );
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in to view reminders." },
      { status: 401, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      prefix: "reminders-due",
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
  const rawWindow = Number(searchParams.get("windowDays") ?? "7");
  const windowDays = Number.isFinite(rawWindow) ? rawWindow : 7;
  const payload = await listDueReminders(viewer.id, { windowDays });

  return NextResponse.json(payload, { headers: PRIVATE });
}
