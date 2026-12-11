import { NextResponse } from "next/server";

import { deleteSiteSession } from "@/lib/browser/site-sessions";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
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
      { error: "Sign in to revoke site logins." },
      { status: 401, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      prefix: "browser-sites-delete",
      key: viewer.id,
      limit: 30,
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

  const { id } = await context.params;
  const ok = await deleteSiteSession(viewer.id, id);
  if (!ok) {
    return NextResponse.json(
      { error: "Site session not found." },
      { status: 404, headers: PRIVATE },
    );
  }
  return NextResponse.json({ ok: true }, { headers: PRIVATE });
}
