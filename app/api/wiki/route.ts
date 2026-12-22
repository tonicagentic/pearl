import { NextResponse } from "next/server";

import {
  createWikiPage,
  ensureWikiBootstrap,
  listWikiPages,
} from "@/lib/db/wiki";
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
    const trash = url.searchParams.get("trash") === "1";
    const bootstrap = url.searchParams.get("bootstrap") === "1";

    if (trash) {
      const pages = await listWikiPages(viewer.id, { trash: true });
      return NextResponse.json({ pages });
    }

    if (bootstrap) {
      const result = await ensureWikiBootstrap(viewer.id);
      return NextResponse.json(result);
    }

    const pages = await listWikiPages(viewer.id);
    return NextResponse.json({ pages });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const viewer = await requireWikiViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    readonly mutationId?: string;
    readonly title?: string;
    readonly markdown?: string;
    readonly parentId?: string | null;
    readonly pageKind?: "page" | "instruction";
  };

  try {
    const page = await createWikiPage(viewer.id, {
      mutationId: body.mutationId,
      title: typeof body.title === "string" ? body.title : undefined,
      markdown: typeof body.markdown === "string" ? body.markdown : undefined,
      parentId: body.parentId === undefined ? null : body.parentId,
      pageKind:
        body.pageKind === "instruction" ? "instruction" : "page",
      actor: "user",
    });
    return NextResponse.json({ page });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}
