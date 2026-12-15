import { NextResponse } from "next/server";

import {
  bumpProjectUpdatedAt,
  createProjectUpdate,
  listProjectUpdates,
} from "@/lib/db/project-updates";
import { getProject } from "@/lib/db/projects";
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

/** List activity updates for a project (includes goal posts filed on it). */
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

  const { id: projectId } = await context.params;
  const owned = await getProject(viewer.id, projectId);
  if (!owned) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const updates = await listProjectUpdates(viewer.id, projectId);
  return NextResponse.json({ updates });
}

/** Post a project activity update. Body: `{ body }`. */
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

  const { id: projectId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    readonly mutationId?: string;
    readonly body?: string;
  };

  try {
    const update = await createProjectUpdate(
      viewer.id,
      projectId,
      typeof body.body === "string" ? body.body : "",
      body.mutationId,
    );
    if (!update) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }
    if (!update.parentVersions) await bumpProjectUpdatedAt(viewer.id, projectId);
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
