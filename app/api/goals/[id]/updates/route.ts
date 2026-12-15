import { NextResponse } from "next/server";

import { getGoal } from "@/lib/db/project-goals";
import {
  bumpProjectUpdatedAt,
  createGoalUpdate,
  listGoalUpdates,
  normalizeProgressStatus,
} from "@/lib/db/project-updates";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

async function requireViewer(request?: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request?.headers);
  if (!viewer || setupStatus.storageMode !== "database") {
    return null;
  }
  return viewer;
}

/** List activity updates for a goal. */
export async function GET(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> },
) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const { id: goalId } = await context.params;
  const owned = await getGoal(viewer.id, goalId);
  if (!owned) {
    return NextResponse.json({ error: "Goal not found." }, { status: 404 });
  }

  const updates = await listGoalUpdates(viewer.id, goalId);
  return NextResponse.json({ updates });
}

/** Post a goal activity update. Body: `{ body, progressStatus? }`. */
export async function POST(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> },
) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const { id: goalId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    readonly mutationId?: string;
    readonly body?: string;
    readonly progressStatus?: string | null;
  };

  try {
    const progressStatus = normalizeProgressStatus(body.progressStatus);
    const update = await createGoalUpdate(
      viewer.id,
      goalId,
      typeof body.body === "string" ? body.body : "",
      progressStatus,
      body.mutationId,
    );
    if (!update) {
      return NextResponse.json({ error: "Goal not found." }, { status: 404 });
    }
    if (!update.parentVersions) await bumpProjectUpdatedAt(viewer.id, update.projectId);
    return NextResponse.json({ update });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to create update.",
      },
      { status: 400 },
    );
  }
}
