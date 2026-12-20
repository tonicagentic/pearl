"use client";

import { makeAssistantToolUI } from "@assistant-ui/react";
import { DriveFileCard } from "@/components/assistant-ui/elements/drive-file-card";
import { driveFilesFromToolResult } from "@/lib/drive/tool-result";

function DriveFilesRender({
  result,
  status,
}: {
  readonly result?: unknown;
  readonly status: { readonly type: string };
}) {
  if (status.type === "running") return null;
  const files = driveFilesFromToolResult(result).filter(
    (file) => file.mimeType !== "application/vnd.google-apps.folder",
  );
  if (files.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 py-1">
      {files.map((file) => (
        <DriveFileCard key={file.id} file={file} />
      ))}
    </div>
  );
}

export const ListDriveFilesToolUI = makeAssistantToolUI<unknown, unknown>({
  toolName: "list_drive_files",
  display: "standalone",
  render: ({ result, status }) => (
    <DriveFilesRender result={result} status={status} />
  ),
});

export const ReadDriveFileToolUI = makeAssistantToolUI<unknown, unknown>({
  toolName: "read_drive_file",
  display: "standalone",
  render: ({ result, status }) => (
    <DriveFilesRender result={result} status={status} />
  ),
});
