import { NextResponse } from "next/server";

import { listWikiRevisions } from "@/lib/db/wiki";
import { requireWikiViewer, wikiErrorResponse } from "@/lib/wiki/http";

type RouteContext = {
  readonly params: Promise<{ readonly id: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const viewer = await requireWikiViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  try {
    const { id } = await context.params;
    const revisions = await listWikiRevisions(viewer.id, id);
    return NextResponse.json({ revisions });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}
