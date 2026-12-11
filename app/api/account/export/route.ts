import { NextResponse } from "next/server";

import { exportUserAccountZip } from "@/lib/account/export-account";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

/** Download a ZIP archive of the signed-in user's Pearl data. */
export async function GET(request: Request) {
  const setup = await getSetupStatus();
  if (!setup.appReady || setup.storageMode !== "database") {
    return NextResponse.json(
      { error: "Data export requires durable database storage." },
      { status: 503, headers: PRIVATE },
    );
  }

  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in required." },
      { status: 401, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      key: viewer.id,
      prefix: "account-export",
      limit: 5,
      windowSeconds: 3600,
    });
    const archive = await exportUserAccountZip(viewer, setup.authMode);
    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(Buffer.from(archive), {
      status: 200,
      headers: {
        ...PRIVATE,
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="pearl-export-${stamp}.zip"`,
      },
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
    console.error("[account] export failed", error);
    return NextResponse.json(
      { error: "Could not build data export. Try again in a moment." },
      { status: 502, headers: PRIVATE },
    );
  }
}
