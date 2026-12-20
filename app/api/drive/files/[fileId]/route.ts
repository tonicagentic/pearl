import { NextResponse } from "next/server";

import {
  exportDriveFileText,
  getDriveFileMetadata,
  openDriveFileMedia,
  resolveDriveToken,
} from "@/lib/agent/drive-api";
import { isDriveFileId } from "@/lib/drive/file-ref";
import {
  DRIVE_PROXY_MAX_BYTES,
  driveFileExceedsCap,
  driveProxyHeaders,
  isDriveFolderMime,
  isGoogleAppsMime,
  sanitizeDriveRangeHeader,
} from "@/lib/drive/proxy";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export async function GET(
  request: Request,
  { params }: { readonly params: Promise<{ readonly fileId: string }> },
) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady) {
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const { fileId } = await params;
  if (!isDriveFileId(fileId)) {
    return NextResponse.json({ error: "Invalid Drive file id." }, { status: 400 });
  }

  const auth = await resolveDriveToken(viewer.id);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: 403 });
  }

  const url = new URL(request.url);
  const download = url.searchParams.get("download") === "1";
  const metaOnly = url.searchParams.get("meta") === "1";
  const exportText = url.searchParams.get("export") === "text";

  try {
    const file = await getDriveFileMetadata(auth.token, fileId);

    if (metaOnly) {
      return NextResponse.json({ file });
    }

    if (isDriveFolderMime(file.mimeType)) {
      return NextResponse.json(
        { error: "Drive folders cannot be previewed." },
        { status: 400 },
      );
    }

    if (isGoogleAppsMime(file.mimeType)) {
      if (!exportText && download) {
        return NextResponse.json(
          {
            error: "This Google file can be opened in Drive or exported as text.",
          },
          { status: 415 },
        );
      }
      const text = await exportDriveFileText(auth.token, file);
      return new NextResponse(text, {
        headers: driveProxyHeaders({
          name: `${file.name}.txt`,
          mimeType: "text/plain; charset=utf-8",
          download,
        }),
      });
    }

    if (driveFileExceedsCap(file.size, DRIVE_PROXY_MAX_BYTES)) {
      return NextResponse.json(
        { error: "This Drive file is too large to preview." },
        { status: 413 },
      );
    }

    const range = sanitizeDriveRangeHeader(request.headers.get("range"));
    const media = await openDriveFileMedia(auth.token, file, { range });
    const headers = driveProxyHeaders({
      name: file.name,
      mimeType: file.mimeType,
      download,
      contentLength: media.headers.get("content-length"),
      contentRange: media.headers.get("content-range"),
      acceptRanges: media.headers.get("accept-ranges"),
    });

    return new NextResponse(media.body, {
      status: media.status,
      headers,
    });
  } catch (cause) {
    const message =
      cause instanceof Error ? cause.message : "Could not read Google Drive file.";
    const status = /→ 404/.test(message) ? 404 : /→ 403/.test(message) ? 403 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
