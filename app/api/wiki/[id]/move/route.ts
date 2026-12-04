import { NextResponse } from "next/server";

import { moveWikiPage } from "@/lib/db/wiki";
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
    readonly parentId?: string | null;
    readonly sortIndex?: number;
  };

  if (
    typeof body.sortIndex !== "number" ||
    !Number.isFinite(body.sortIndex)
  ) {
    return NextResponse.json(
      { error: "sortIndex is required." },
      { status: 400 },
    );
  }

  try {
    const page = await moveWikiPage(viewer.id, id, {
      parentId: body.parentId === undefined ? null : body.parentId,
      sortIndex: body.sortIndex,
    });
    if (!page) {
      return NextResponse.json({ error: "Page not found." }, { status: 404 });
    }
    return NextResponse.json({ page });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}
