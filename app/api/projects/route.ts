import { NextResponse } from "next/server";

import { listLabelsForProjects } from "@/lib/db/project-labels";
import {
  createProject,
  listProjectIssueCounts,
  listProjects,
} from "@/lib/db/projects";
import { serializeProject } from "@/lib/projects/serialize";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

/** Authenticated project list/create for web + mobile. */
export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const projects = await listProjects(viewer.id);
  const projectIds = projects.map((row) => row.id);
  const [labelsByProject, issueCountsByProject] = await Promise.all([
    listLabelsForProjects(viewer.id, projectIds),
    listProjectIssueCounts(viewer.id, projectIds),
  ]);
  return NextResponse.json({
    projects: projects.map((row) =>
      serializeProject(
        row,
        labelsByProject.get(row.id) ?? [],
        issueCountsByProject.get(row.id),
      ),
    ),
  });
}

export async function POST(request: Request) {
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { error: "Sign in with durable storage configured." },
      { status: 401 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    readonly name?: string;
    readonly instructions?: string;
    readonly iconKey?: string | null;
    readonly color?: string | null;
  };

  try {
    const project = await createProject(viewer.id, {
      name: body.name ?? "",
      instructions: body.instructions,
      iconKey: body.iconKey,
      color: body.color,
    });
    return NextResponse.json({ project: serializeProject(project) });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to create project.",
      },
      { status: 400 },
    );
  }
}
