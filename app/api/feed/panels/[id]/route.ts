import { NextResponse } from "next/server";

import {
  archiveFeedPanel,
  deleteFeedPanel,
  getFeedPanel,
  updateFeedPanel,
} from "@/lib/feed/panels";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

type PatchBody = {
  readonly title?: string;
  readonly subtitle?: string | null;
  readonly specJson?: Record<string, unknown>;
  readonly stateJson?: Record<string, unknown>;
  readonly position?: number;
  readonly pinned?: boolean;
  readonly archive?: boolean;
  readonly chatId?: string | null;
};

async function requireViewer(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return {
      error: NextResponse.json(
        { error: "Feed is unavailable." },
        { status: 503, headers: PRIVATE },
      ),
    } as const;
  }
  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return {
      error: NextResponse.json(
        { error: "Sign in to manage Feed panels." },
        { status: 401, headers: PRIVATE },
      ),
    } as const;
  }
  try {
    await enforceRateLimit({
      prefix: "feed-panel",
      key: viewer.id,
      limit: 60,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return {
        error: NextResponse.json(
          { error: error.message },
          {
            status: 429,
            headers: { ...PRIVATE, "Retry-After": String(error.retryAfter) },
          },
        ),
      } as const;
    }
    throw error;
  }
  return { viewer } as const;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireViewer(request);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const panel = await getFeedPanel(auth.viewer.id, id);
  if (!panel || panel.archivedAt) {
    return NextResponse.json(
      { error: "Panel not found." },
      { status: 404, headers: PRIVATE },
    );
  }
  return NextResponse.json({ panel }, { headers: PRIVATE });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireViewer(request);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;

  let body: PatchBody;
  try {
    body = (await request.json()) as PatchBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: PRIVATE },
    );
  }

  try {
    if (body.archive) {
      const archived = await archiveFeedPanel(auth.viewer.id, id);
      if (!archived) {
        return NextResponse.json(
          { error: "Panel not found." },
          { status: 404, headers: PRIVATE },
        );
      }
      return NextResponse.json({ panel: archived }, { headers: PRIVATE });
    }

    const updated = await updateFeedPanel(auth.viewer.id, id, {
      title: body.title,
      subtitle: body.subtitle,
      specJson: body.specJson,
      stateJson: body.stateJson,
      position: body.position,
      pinned: body.pinned,
      chatId: body.chatId,
    });
    if (!updated) {
      return NextResponse.json(
        { error: "Panel not found." },
        { status: 404, headers: PRIVATE },
      );
    }
    return NextResponse.json({ panel: updated }, { headers: PRIVATE });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Could not update panel.",
      },
      { status: 400, headers: PRIVATE },
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireViewer(request);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const ok = await deleteFeedPanel(auth.viewer.id, id);
  if (!ok) {
    return NextResponse.json(
      { error: "Panel not found." },
      { status: 404, headers: PRIVATE },
    );
  }
  return NextResponse.json({ ok: true }, { headers: PRIVATE });
}
