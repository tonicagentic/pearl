import { NextResponse } from "next/server";
import { del, list } from "@vercel/blob";
import {
  artifactsPrefix,
  isSafeScopedArtifactPathname,
} from "@/agent/lib/artifacts";
import {
  deleteProjectArtifactLinksByPathname,
  listUserProjectArtifactLinks,
} from "@/lib/db/project-artifacts";
import { artifactKindFromBasename } from "@/lib/library/artifact-kind";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

// Stored artifacts: the durable, principal-scoped copies the agent syncs with
// save_artifact and restores at session start (docs:
// artifact-persistence-plan.md). Blob calls stay server-side behind the app's
// auth; the browser never receives Blob credentials.

export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();

  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { error: "Stored artifacts require database-backed storage." },
      { status: 503 },
    );
  }

  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const prefix = artifactsPrefix({
    principalId: viewer.id,
    principalType: "user",
  });

  if (!prefix) {
    return NextResponse.json(
      { error: "No artifact scope for this principal." },
      { status: 403 },
    );
  }

  try {
    const [{ blobs }, projectLinks] = await Promise.all([
      list({ prefix }),
      listUserProjectArtifactLinks(viewer.id),
    ]);

    return NextResponse.json({
      artifacts: blobs.map((blob) => {
        const basename = blob.pathname.slice(prefix.length);
        return {
          pathname: blob.pathname,
          basename,
          size: blob.size,
          uploadedAt: blob.uploadedAt.toISOString(),
          kind: artifactKindFromBasename(basename),
        };
      }),
      projectLinks,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to list artifacts",
      },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  const setupStatus = await getSetupStatus();

  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { error: "Stored artifacts require database-backed storage." },
      { status: 503 },
    );
  }

  const viewer = await getServerViewer(setupStatus, request.headers);

  if (!viewer) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const prefix = artifactsPrefix({
    principalId: viewer.id,
    principalType: "user",
  });

  let pathname: string | undefined;

  try {
    const body = (await request.json()) as { readonly pathname?: string };
    pathname = body.pathname;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!isSafeScopedArtifactPathname(pathname, prefix)) {
    return NextResponse.json(
      { error: "pathname is required and must be one of your artifacts." },
      { status: 400 },
    );
  }

  try {
    await del(pathname);
    await deleteProjectArtifactLinksByPathname(viewer.id, pathname);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to delete artifact",
      },
      { status: 500 },
    );
  }
}
