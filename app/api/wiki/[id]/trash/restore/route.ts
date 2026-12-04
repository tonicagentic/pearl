import { NextResponse } from "next/server";

import { restoreWikiPageFromTrash } from "@/lib/db/wiki";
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

  try {
    const { id } = await context.params;
    const page = await restoreWikiPageFromTrash(viewer.id, id);
    if (!page) {
      return NextResponse.json(
        { error: "Trashed page not found." },
        { status: 404 },
      );
    }
    return NextResponse.json({ page });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}
