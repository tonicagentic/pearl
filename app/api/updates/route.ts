import { NextResponse } from "next/server";

import { listRecentUpdates } from "@/lib/db/project-updates";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

/** Recent activity feed across the viewer's goals and projects. */
export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const url = new URL(request.url);
  const limitRaw = url.searchParams.get("limit");
  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : undefined;
  const updates = await listRecentUpdates(
    viewer.id,
    Number.isFinite(limit) ? limit : undefined,
  );
  return NextResponse.json({ updates });
}
