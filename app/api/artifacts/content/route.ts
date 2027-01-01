import { NextResponse } from "next/server";
import {
  artifactsPrefix,
  isSafeScopedArtifactPathname,
} from "@/agent/lib/artifacts";
import { getPrivateBlobIdentity } from "@/lib/blob/identity";
import { readEditableFile, writeEditableFile } from "@/lib/library/editable-file";
import { artifactObjectPath, scopedArtifactPrefix } from "@/lib/library/artifact-catalog";
import { checkFileVersion, FileEditError } from "@/lib/library/file-edit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

// Artifact content: served server-side so the browser never talks to Blob
// directly. The project store is private — read via authenticated get().
// `?download=1` adds a Content-Disposition attachment header.
// PUT overwrites text/markdown bodies for the Library editor.

const ACTIVE_WEB_CONTENT_TYPE =
  /\b(html|xhtml|svg|javascript|ecmascript|xml)\b/i;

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

  const { searchParams } = new URL(request.url);
  const pathname = searchParams.get("pathname");

  if (!prefix || !isSafeScopedArtifactPathname(pathname, prefix) || !scopedArtifactPrefix(viewer.id, pathname)) {
    return NextResponse.json(
      { error: "pathname is required and must be one of your artifacts." },
      { status: 400 },
    );
  }

  try {
    const objectPath = await artifactObjectPath(viewer.id, pathname);
    const result = objectPath ? await getPrivateBlobIdentity(objectPath) : null;

    if (!result || result.statusCode !== 200 || !result.stream) {
      return NextResponse.json(
        { error: "Artifact not readable from storage." },
        { status: 404 },
      );
    }

    const contentType =
      result.blob.contentType ?? "application/octet-stream";
    const basename = pathname.slice(prefix.length);
    const headers = new Headers({
      "content-type": contentType,
      etag: result.blob.etag,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    });

    if (ACTIVE_WEB_CONTENT_TYPE.test(contentType)) {
      headers.set("content-security-policy", "sandbox; default-src 'none'");
    }

    if (searchParams.get("download")) {
      headers.set(
        "content-disposition",
        `attachment; filename="${basename.replace(/[^\w.-]/g, "_")}"`,
      );
    }

    return new Response(result.stream, { headers });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to read artifact",
      },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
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
  let content: string | undefined;

  try {
    const body = (await request.json()) as {
      readonly pathname?: string;
      readonly content?: string;
    };
    pathname = body.pathname;
    content = body.content;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!prefix || !isSafeScopedArtifactPathname(pathname, prefix) || !scopedArtifactPrefix(viewer.id, pathname)) {
    return NextResponse.json(
      { error: "pathname is required and must be one of your artifacts." },
      { status: 400 },
    );
  }

  if (typeof content !== "string") {
    return NextResponse.json(
      { error: "content must be a string." },
      { status: 400 },
    );
  }

  try {
    const target = { kind: "artifact", fileId: pathname } as const;
    const current = await readEditableFile(viewer.id, target);
    // Older clients don't send If-Match. Still protect the read/write window.
    if (current.content !== content) {
      checkFileVersion(current, request.headers.get("if-match") ?? current.version);
    }
    const saved = current.content === content ? current :
      await writeEditableFile(viewer.id, target, content, current.version);
    return NextResponse.json(
      { ok: true, pathname, basename: pathname.slice(prefix.length), etag: saved.version },
      { headers: { etag: saved.version } },
    );
  } catch (error) {
    if (error instanceof FileEditError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to save artifact",
      },
      { status: 500 },
    );
  }
}
