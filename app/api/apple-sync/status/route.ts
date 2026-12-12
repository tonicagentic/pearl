import { NextResponse } from "next/server";

import { getAppleSyncStatus } from "@/lib/apple-sync/store";
import { PRIVATE_HEADERS, requireAppleSyncViewer } from "../_auth";

export async function GET(request: Request) {
  const auth = await requireAppleSyncViewer(request);
  if (!auth.ok) return auth.response;

  const status = await getAppleSyncStatus(auth.viewer.id);
  return NextResponse.json(status, { headers: PRIVATE_HEADERS });
}
