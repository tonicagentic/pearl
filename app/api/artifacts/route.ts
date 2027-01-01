import { NextResponse } from "next/server";
import {
  artifactsPrefix,
  isSafeScopedArtifactPathname,
} from "@/agent/lib/artifacts";
import { listUserProjectArtifactLinks } from "@/lib/db/project-artifacts";
import { collectRetiredArtifactObjects, deleteArtifact, visibleArtifacts } from "@/lib/library/artifact-catalog";
import { artifactKindFromBasename } from "@/lib/library/artifact-kind";
import { artifactDisplayName, MAX_INLINE_ARTIFACT_BYTES } from "@/lib/library/artifact-upload";
import { matchesArtifactType, publishUpload, readUpload, uploadPath } from "@/lib/library/artifact-upload-server";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

// Stored artifacts: the durable, principal-scoped copies the agent syncs with
// save_artifact and restores at session start (docs:
// artifact-persistence-plan.md). Large uploads use the separate, scoped
// staging endpoint; the browser never receives store credentials.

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
    const [blobs, projectLinks] = await Promise.all([
      visibleArtifacts(viewer.id),
      listUserProjectArtifactLinks(viewer.id),
    ]);

    return NextResponse.json({
      artifacts: blobs.map((blob) => {
        const basename = artifactDisplayName(blob.pathname.slice(prefix.length));
        return {
          pathname: blob.pathname,
          basename,
          size: blob.size,
          uploadedAt: blob.uploadedAt,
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

/** The upload UUID is stable across outbox retries and filename collisions. */
export async function POST(request: Request) {
  const status = await getSetupStatus();
  if (!status.appReady || status.storageMode !== "database") {
    return NextResponse.json({ error: "Storage unavailable." }, { status: 503 });
  }
  const viewer = await getServerViewer(status, request.headers);
  if (!viewer) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const prefix = artifactsPrefix({ principalId: viewer.id, principalType: "user" });
  const params = new URL(request.url).searchParams;
  const name = params.get("name") ?? "";
  const id = params.get("id") ?? "";
  const pathname = uploadPath(prefix, id, name);
  if (!pathname) {
    return NextResponse.json({ error: "Invalid upload." }, { status: 400 });
  }
  if (Number(request.headers.get("content-length")) > MAX_INLINE_ARTIFACT_BYTES) {
    return NextResponse.json({ error: "File is too large." }, { status: 413 });
  }
  const bytes = await readUpload(request.body, MAX_INLINE_ARTIFACT_BYTES);
  if (!bytes) {
    return NextResponse.json({ error: "Invalid file size." }, { status: 413 });
  }
  if (!await matchesArtifactType(name, bytes)) {
    return NextResponse.json({ error: "File contents do not match the extension. Text must be UTF-8." }, { status: 415 });
  }
  return publishUpload(viewer.id, pathname, bytes, request.signal);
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
    await deleteArtifact(viewer.id, pathname);
    await collectRetiredArtifactObjects(viewer.id).catch(() => undefined);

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
