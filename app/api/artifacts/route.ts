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
import { artifactDisplayName, MAX_INLINE_ARTIFACT_BYTES } from "@/lib/library/artifact-upload";
import { matchesArtifactType, publishUpload, readUpload, uploadPath } from "@/lib/library/artifact-upload-server";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { fileChatTurn } from "@/lib/db/schema";
import { deleteArtifactPlacement } from "@/lib/db/file-folders";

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
      listAllArtifacts(prefix),
      listUserProjectArtifactLinks(viewer.id),
    ]);

    return NextResponse.json({
      artifacts: blobs.map((blob) => {
        const basename = artifactDisplayName(blob.pathname.slice(prefix.length));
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

async function listAllArtifacts(prefix: string) {
  let page = await list({ prefix });
  const blobs = [...page.blobs];
  while (page.hasMore && page.cursor) {
    page = await list({ prefix, cursor: page.cursor });
    blobs.push(...page.blobs);
  }
  return blobs;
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
  return publishUpload(pathname, bytes, request.signal);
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
    await Promise.all([
      deleteProjectArtifactLinksByPathname(viewer.id, pathname),
      deleteArtifactPlacement(viewer.id, pathname),
      db.delete(fileChatTurn).where(and(
        eq(fileChatTurn.userId, viewer.id), eq(fileChatTurn.kind, "artifact"), eq(fileChatTurn.fileId, pathname),
      )),
    ]);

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
