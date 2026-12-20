/** Google Drive file IDs are URL-safe tokens, never paths. */
const DRIVE_FILE_ID_RE = /^[a-zA-Z0-9_-]{10,128}$/;

const DRIVE_HOST_RE = /(?:^|\.)drive\.google\.com$/i;
const DOCS_HOST_RE = /(?:^|\.)docs\.google\.com$/i;

export type DrivePreviewKind =
  | "audio"
  | "pdf"
  | "markdown"
  | "text"
  | "doc"
  | "folder"
  | "other";

export function isDriveFileId(value: string | null | undefined): value is string {
  return typeof value === "string" && DRIVE_FILE_ID_RE.test(value);
}

/** Same-origin proxy URL for a Drive file the signed-in user can read. */
export function driveFileProxyUrl(
  fileId: string,
  options?: { readonly download?: boolean; readonly meta?: boolean; readonly exportText?: boolean },
): string {
  const params = new URLSearchParams();
  if (options?.download) params.set("download", "1");
  if (options?.meta) params.set("meta", "1");
  if (options?.exportText) params.set("export", "text");
  const query = params.toString();
  return `/api/drive/files/${encodeURIComponent(fileId)}${query ? `?${query}` : ""}`;
}

export function driveCanvasPath(file: {
  readonly id: string;
  readonly name: string;
}): string {
  const safeName = file.name.replace(/[/\\?%*:|"<>]/g, "_").trim() || "file";
  return `drive/${file.id}/${safeName}`;
}

export function parseDriveCanvasPath(
  path: string,
): { readonly fileId: string; readonly name: string } | null {
  const match = /^drive\/([a-zA-Z0-9_-]{10,128})\/(.+)$/.exec(path);
  if (!match?.[1] || !match[2] || !isDriveFileId(match[1])) return null;
  return { fileId: match[1], name: match[2] };
}

/**
 * Extract a Drive file id from common share / open URLs.
 * Folders are ignored — those are not previewable files.
 */
export function parseDriveFileIdFromUrl(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (!DRIVE_HOST_RE.test(host) && !DOCS_HOST_RE.test(host)) return null;

  if (/\/folders\//i.test(url.pathname)) return null;

  const fileMatch = /\/file\/d\/([a-zA-Z0-9_-]+)/.exec(url.pathname);
  if (fileMatch?.[1] && isDriveFileId(fileMatch[1])) return fileMatch[1];

  const docsMatch =
    /\/(?:document|spreadsheets|presentation|forms)\/d\/([a-zA-Z0-9_-]+)/.exec(
      url.pathname,
    );
  if (docsMatch?.[1] && isDriveFileId(docsMatch[1])) return docsMatch[1];

  const openId = url.searchParams.get("id");
  if (openId && isDriveFileId(openId) && /\/(?:open|uc|file)/i.test(url.pathname)) {
    return openId;
  }
  return null;
}

export function drivePreviewKind(args: {
  readonly name?: string | null;
  readonly mimeType?: string | null;
}): DrivePreviewKind {
  const mime = (args.mimeType ?? "").toLowerCase();
  const name = (args.name ?? "").toLowerCase();
  if (mime === "application/vnd.google-apps.folder") return "folder";
  if (
    mime.startsWith("audio/") ||
    /\.(m4a|mp3|wav|aac|ogg|flac|opus)$/i.test(name)
  ) {
    return "audio";
  }
  if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (
    mime === "text/markdown" ||
    mime === "text/x-markdown" ||
    /\.mdx?$/i.test(name)
  ) {
    return "markdown";
  }
  if (
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml"
  ) {
    return "text";
  }
  if (mime.startsWith("application/vnd.google-apps.")) return "doc";
  return "other";
}

export function drivePreviewKindLabel(kind: DrivePreviewKind): string {
  switch (kind) {
    case "audio":
      return "Audio";
    case "pdf":
      return "PDF";
    case "markdown":
      return "Markdown";
    case "text":
      return "Text";
    case "doc":
      return "Google Doc";
    case "folder":
      return "Folder";
    default:
      return "File";
  }
}

export function formatDriveFileSize(size: string | null | undefined): string | null {
  if (!size) return null;
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10_485_760 ? 1 : 0)} MB`;
}

export function isDriveAudioMime(mimeType: string, name?: string | null): boolean {
  return drivePreviewKind({ mimeType, name }) === "audio";
}

export function isDrivePdfMime(mimeType: string, name?: string | null): boolean {
  return drivePreviewKind({ mimeType, name }) === "pdf";
}
