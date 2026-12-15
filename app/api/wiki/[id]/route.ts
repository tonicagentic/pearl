import { NextResponse } from "next/server";

import {
  getWikiPage,
  saveWikiPage,
  softDeleteWikiPage,
} from "@/lib/db/wiki";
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
    const page = await getWikiPage(viewer.id, id, {
      includeDeleted: new URL(request.url).searchParams.get("trash") === "1",
    });
    if (!page) {
      return NextResponse.json({ error: "Page not found." }, { status: 404 });
    }
    return NextResponse.json({ page });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const viewer = await requireWikiViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    readonly title?: string;
    readonly markdown?: string;
    readonly expectedVersion?: number;
  };

  if (
    typeof body.expectedVersion !== "number" ||
    !Number.isFinite(body.expectedVersion)
  ) {
    return NextResponse.json(
      { error: "expectedVersion is required." },
      { status: 400 },
    );
  }

  try {
    const result = await saveWikiPage(viewer.id, id, {
      title: typeof body.title === "string" ? body.title : undefined,
      markdown: typeof body.markdown === "string" ? body.markdown : undefined,
      expectedVersion: body.expectedVersion,
      actor: "user",
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: "Conflict", page: result.page, conflict: true },
        { status: 409 },
      );
    }

    return NextResponse.json({
      page: result.page,
      coalesced: result.coalesced,
    });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const viewer = await requireWikiViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  try {
    const { id } = await context.params;
    const ok = await softDeleteWikiPage(viewer.id, id);
    if (!ok) {
      return NextResponse.json({ error: "Page not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return wikiErrorResponse(error);
  }
}
