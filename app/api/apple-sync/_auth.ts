import { NextResponse } from "next/server";

import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

export async function requireAppleSyncViewer(request: Request) {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer || setup.storageMode !== "database") {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: "Sign in with durable storage configured." },
        { status: 401, headers: PRIVATE_HEADERS },
      ),
    };
  }
  return { ok: true as const, viewer };
}
