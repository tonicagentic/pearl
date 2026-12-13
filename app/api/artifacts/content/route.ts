import { NextResponse } from "next/server";
import { get } from "@vercel/blob";
import {
  artifactsPrefix,
  isSafeScopedArtifactPathname,
} from "@/agent/lib/artifacts";
import { contentTypeForWorkspacePath } from "@/agent/lib/design-files";
import { putPrivateBlob } from "@/lib/blob/private";
import { isEditableCanvasPath } from "@/lib/design/file-preview";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

// Artifact content: served server-side so the browser never talks to Blob
// directly. The project store is private — read via authenticated get().
// `?download=1` adds a Content-Disposition attachment header.
// PUT overwrites text/markdown bodies for the Library editor.

const MAX_TEXT_BYTES = 202_000;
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

  if (!prefix || !isSafeScopedArtifactPathname(pathname, prefix)) {
    return NextResponse.json(
      { error: "pathname is required and must be one of your artifacts." },
      { status: 400 },
    );
  }

  try {
    const result = await get(pathname, { access: "private" });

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

  if (!prefix || !isSafeScopedArtifactPathname(pathname, prefix)) {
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

  const basename = pathname.slice(prefix.length);
  if (!isEditableCanvasPath(basename)) {
    return NextResponse.json(
      { error: "Only text and markdown artifacts can be edited." },
      { status: 400 },
    );
  }

  if (content.length > MAX_TEXT_BYTES) {
    return NextResponse.json(
      { error: `Content must be ${MAX_TEXT_BYTES} characters or fewer.` },
      { status: 400 },
    );
  }

  try {
    const existing = await get(pathname, { access: "private" });
    if (!existing || existing.statusCode !== 200) {
      return NextResponse.json(
        { error: "Artifact not found." },
        { status: 404 },
      );
    }

    await putPrivateBlob(pathname, content, {
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: contentTypeForWorkspacePath(basename),
      signGet: false,
    });

    return NextResponse.json({ ok: true, pathname, basename });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to save artifact",
      },
      { status: 500 },
    );
  }
}
