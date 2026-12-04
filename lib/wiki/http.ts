import { NextResponse } from "next/server";

import { WikiError } from "@/lib/db/wiki";
import { WikiCryptoError } from "@/lib/crypto/wiki";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import type { Viewer } from "@/lib/chat/types";

export async function requireWikiViewer(
  request?: Request,
): Promise<Viewer | null> {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request?.headers);
  if (!viewer || setupStatus.storageMode !== "database") {
    return null;
  }
  return viewer;
}

export function wikiErrorResponse(error: unknown) {
  if (error instanceof WikiError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof WikiCryptoError) {
    const detail =
      process.env.NODE_ENV !== "production" ? ` (${error.message})` : "";
    return NextResponse.json(
      { error: `Wiki encryption is not configured.${detail}` },
      { status: 503 },
    );
  }
  return NextResponse.json(
    {
      error: error instanceof Error ? error.message : "Wiki request failed.",
    },
    { status: 400 },
  );
}
