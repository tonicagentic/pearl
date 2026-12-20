"use client";

import { useEffect, useMemo, useState } from "react";
import {
  FileIcon,
  FileTextIcon,
  MusicIcon,
} from "@/components/ui/icons";
import { useOptionalCanvas } from "@/components/assistant-ui/elements/canvas-context";
import {
  driveCanvasPath,
  driveFileProxyUrl,
  drivePreviewKind,
  drivePreviewKindLabel,
  formatDriveFileSize,
  type DrivePreviewKind,
} from "@/lib/drive/file-ref";
import { driveFilesFromToolResult } from "@/lib/drive/tool-result";
import { cn } from "@/lib/utils";
import { mono, paper } from "@/lib/surfaces";

export { driveFilesFromToolResult };

export type DriveFileCardFile = {
  readonly id: string;
  readonly name: string;
  readonly mimeType?: string | null;
  readonly size?: string | null;
  readonly webViewLink?: string | null;
};

function KindIcon({ kind }: { readonly kind: DrivePreviewKind }) {
  const className = "size-4";
  if (kind === "audio") return <MusicIcon className={className} aria-hidden />;
  if (kind === "pdf" || kind === "markdown" || kind === "text" || kind === "doc") {
    return <FileTextIcon className={className} aria-hidden />;
  }
  return <FileIcon className={className} aria-hidden />;
}

async function fetchDriveMeta(fileId: string): Promise<DriveFileCardFile | null> {
  try {
    const res = await fetch(driveFileProxyUrl(fileId, { meta: true }));
    if (!res.ok) return null;
    const data = (await res.json()) as { file?: DriveFileCardFile };
    return data.file ?? null;
  } catch {
    return null;
  }
}

async function openDriveFileInCanvas(
  file: DriveFileCardFile,
  openPath: (path: string, content?: string) => void,
) {
  const kind = drivePreviewKind(file);
  const path = driveCanvasPath(file);
  if (kind === "pdf") {
    openPath(path.endsWith(".pdf") ? path : `${path}.pdf`, driveFileProxyUrl(file.id));
    return;
  }
  if (kind === "audio") {
    openPath(path, driveFileProxyUrl(file.id));
    return;
  }
  if (kind === "markdown" || kind === "text" || kind === "doc") {
    const res = await fetch(
      driveFileProxyUrl(file.id, kind === "doc" ? { exportText: true } : undefined),
    );
    if (!res.ok) return;
    const text = await res.text();
    const markdownPath =
      kind === "markdown" && !/\.mdx?$/i.test(path) ? `${path}.md` : path;
    openPath(markdownPath, text);
    return;
  }
  if (file.webViewLink) {
    window.open(file.webViewLink, "_blank", "noopener,noreferrer");
  }
}

export function DriveFileCard({
  file: fileProp,
  fileId,
  label,
  className,
}: {
  readonly file?: DriveFileCardFile;
  readonly fileId?: string;
  readonly label?: string;
  readonly className?: string;
}) {
  const canvas = useOptionalCanvas();
  const [file, setFile] = useState<DriveFileCardFile | null>(
    fileProp ??
      (fileId
        ? { id: fileId, name: label?.trim() || "Drive file" }
        : null),
  );
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    if (fileProp) {
      setFile(fileProp);
      return;
    }
    if (!fileId) return;
    let cancelled = false;
    void fetchDriveMeta(fileId).then((meta) => {
      if (cancelled || !meta) return;
      setFile({
        ...meta,
        name: meta.name || label?.trim() || "Drive file",
      });
    });
    return () => {
      cancelled = true;
    };
  }, [fileId, fileProp, label]);

  const kind = useMemo(
    () => drivePreviewKind({ name: file?.name, mimeType: file?.mimeType }),
    [file],
  );
  if (!file) return null;

  const size = formatDriveFileSize(file.size);
  const meta = [drivePreviewKindLabel(kind), size].filter(Boolean).join(" · ");
  const proxyUrl = driveFileProxyUrl(file.id);

  const open = async () => {
    if (opening) return;
    setOpening(true);
    try {
      if (canvas) {
        await openDriveFileInCanvas(file, canvas.openPath);
        return;
      }
      window.open(proxyUrl, "_blank", "noopener,noreferrer");
    } finally {
      setOpening(false);
    }
  };

  return (
    <div
      data-slot="drive-file-card"
      className={cn(
        paper,
        "flex w-full max-w-sm flex-col overflow-hidden rounded-2xl text-left",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => void open()}
        className="flex items-start gap-3 p-3.5 text-left transition-transform duration-150 hover:-translate-y-px active:scale-[0.98]"
      >
        <span className="bg-foreground/[0.05] text-foreground/45 flex size-9 shrink-0 items-center justify-center rounded-xl">
          <KindIcon kind={kind} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium">{file.name}</span>
          <span className={cn(mono, "text-foreground/40 mt-0.5 block")}>
            {opening ? "Opening…" : meta}
          </span>
        </span>
      </button>
      {kind === "audio" ? (
        <div className="px-3.5 pb-3.5">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio className="w-full" src={proxyUrl} controls preload="metadata" />
        </div>
      ) : null}
      {file.webViewLink ? (
        <a
          href={file.webViewLink}
          target="_blank"
          rel="noreferrer"
          className="text-muted-foreground px-3.5 pb-3 text-[12px] underline-offset-2 hover:underline"
        >
          Open in Drive
        </a>
      ) : null}
    </div>
  );
}

export function isDriveFileCardElement(node: unknown): boolean {
  return (
    typeof node === "object" &&
    node !== null &&
    "props" in node &&
    typeof (node as { props?: { "data-slot"?: string } }).props === "object" &&
    (node as { props?: { "data-slot"?: string } }).props?.["data-slot"] ===
      "drive-file-card"
  );
}

