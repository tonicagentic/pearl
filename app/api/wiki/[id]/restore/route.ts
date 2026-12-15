import { NextResponse } from "next/server";

import { restoreWikiRevision } from "@/lib/db/wiki";
import { requireWikiViewer, wikiErrorResponse } from "@/lib/wiki/http";

type RouteContext = {
  readonly params: Promise<{ readonly id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const viewer = await requireWikiViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    readonly revisionId?: string;
    readonly expectedVersion?: number;
  };

  if (typeof body.revisionId !== "string" || !body.revisionId.trim()) {
    return NextResponse.json(
      { error: "revisionId is required." },
      { status: 400 },
    );
  }

  if (body.expectedVersion !== undefined &&
      (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1)) {
    return NextResponse.json({ error: "Invalid page version." }, { status: 400 });
  }

  try {
    const page = await restoreWikiRevision(
      viewer.id,
      id,
      body.revisionId.trim(),
      body.expectedVersion,
    );
    return NextResponse.json({ page });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}
