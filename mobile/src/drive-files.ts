import { File, Paths } from "expo-file-system";

import { driveFileProxyUrl } from "../../lib/drive/file-ref";
import { authedFetch } from "./http";
import { AGENT_URL } from "./eve-transport";

export type DriveFileMeta = {
  readonly id: string;
  readonly name: string;
  readonly mimeType?: string | null;
  readonly size?: string | null;
  readonly webViewLink?: string | null;
};

function sanitizeName(name: string): string {
  const cleaned = name.replace(/[/\\?%*:|"<>]/g, "_").trim();
  return cleaned || "drive-file";
}

export async function fetchDriveFileMeta(
  fileId: string,
): Promise<DriveFileMeta | null> {
  try {
    const response = await authedFetch(driveFileProxyUrl(fileId, { meta: true }));
    if (!response.ok) return null;
    const data = (await response.json()) as { file?: DriveFileMeta };
    return data.file ?? null;
  } catch {
    return null;
  }
}

export async function fetchDriveFileText(
  fileId: string,
  options?: { readonly exportText?: boolean },
): Promise<string | null> {
  try {
    const response = await authedFetch(
      driveFileProxyUrl(fileId, { exportText: options?.exportText }),
    );
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

export async function downloadDriveFileToCache(args: {
  readonly fileId: string;
  readonly name: string;
}): Promise<string | null> {
  try {
    const response = await authedFetch(driveFileProxyUrl(args.fileId));
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    const file = new File(
      Paths.cache,
      `pearl-drive-${args.fileId}-${sanitizeName(args.name)}`,
    );
    file.create({ overwrite: true });
    file.writeSync(bytes);
    return file.uri;
  } catch {
    return null;
  }
}

export function driveProxyAbsoluteUrl(fileId: string): string {
  return `${AGENT_URL}${driveFileProxyUrl(fileId)}`;
}
