import { NextResponse } from "next/server";

import { searchWiki } from "@/lib/db/wiki";
import { requireWikiViewer, wikiErrorResponse } from "@/lib/wiki/http";

export async function GET(request: Request) {
  const viewer = await requireWikiViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  try {
    const url = new URL(request.url);
    const q = url.searchParams.get("q") ?? "";
    const hits = await searchWiki(viewer.id, q);
    return NextResponse.json({ hits });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}
