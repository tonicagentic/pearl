import { NextResponse } from "next/server";

import { getProject } from "@/lib/db/projects";
import {
  deleteProjectGoal,
  getProjectGoal,
  updateProjectGoal,
} from "@/lib/db/project-goals";
import type { ProjectGoalStatus } from "@/lib/db/schema";
import { deleteResponse, expectedVersion, mutationFailure } from "@/lib/offline-http";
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

export async function GET(
  request: Request,
  context: {
    readonly params: Promise<{
      readonly id: string;
      readonly goalId: string;
    }>;
  },
) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const { id: projectId, goalId } = await context.params;
  const owned = await getProject(viewer.id, projectId);
  if (!owned) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const goal = await getProjectGoal(viewer.id, projectId, goalId);
  if (!goal) {
    return NextResponse.json({ error: "Goal not found." }, { status: 404 });
  }
  return NextResponse.json({ goal });
}

export async function PATCH(
  request: Request,
  context: {
    readonly params: Promise<{
      readonly id: string;
      readonly goalId: string;
    }>;
  },
) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const { id: projectId, goalId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    readonly title?: string;
    readonly status?: ProjectGoalStatus;
    readonly targetDate?: string | null;
    readonly notes?: string | null;
  };

  try {
    const goal = await updateProjectGoal(viewer.id, projectId, goalId, body, expectedVersion(request));
    if (!goal) {
      return NextResponse.json({ error: "Goal not found." }, { status: 404 });
    }
    return NextResponse.json({ goal });
  } catch (error) {
    return mutationFailure(error, "Failed to update goal.");
  }
}

export async function DELETE(
  request: Request,
  context: {
    readonly params: Promise<{
      readonly id: string;
      readonly goalId: string;
    }>;
  },
) {
  const viewer = await requireViewer(request);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const { id: projectId, goalId } = await context.params;
  const owned = await getProject(viewer.id, projectId);
  if (!owned) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  return deleteResponse(request, "Goal", (version) =>
    deleteProjectGoal(viewer.id, projectId, goalId, version),
  );
}
