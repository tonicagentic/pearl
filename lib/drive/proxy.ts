import { dispositionFilename } from "@/lib/design/chat-file-url";

export const DRIVE_PROXY_MAX_BYTES = 50 * 1024 * 1024;
export const DRIVE_PDF_READ_MAX_BYTES = 10 * 1024 * 1024;
export const DRIVE_AUDIO_TRANSCRIBE_MAX_BYTES = 25 * 1024 * 1024;

const GOOGLE_APPS_PREFIX = "application/vnd.google-apps.";

export function isGoogleAppsMime(mimeType: string): boolean {
  return mimeType.startsWith(GOOGLE_APPS_PREFIX);
}

export function isDriveFolderMime(mimeType: string): boolean {
  return mimeType === "application/vnd.google-apps.folder";
}

export function driveFileExceedsCap(
  size: string | null | undefined,
  cap: number,
): boolean {
  if (!size) return false;
  const bytes = Number(size);
  return Number.isFinite(bytes) && bytes > cap;
}

export function driveProxyHeaders(args: {
  readonly name: string;
  readonly mimeType: string;
  readonly download: boolean;
  readonly contentLength?: string | null;
  readonly contentRange?: string | null;
  readonly acceptRanges?: string | null;
}): Headers {
  const headers = new Headers({
    "content-type": args.mimeType || "application/octet-stream",
    "content-disposition": `${args.download ? "attachment" : "inline"}; filename="${dispositionFilename(args.name)}"`,
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
    "accept-ranges": args.acceptRanges || "bytes",
  });
  if (args.contentLength) headers.set("content-length", args.contentLength);
  if (args.contentRange) headers.set("content-range", args.contentRange);
  if (/\b(html|xhtml|svg|javascript|xml)\b/i.test(args.mimeType)) {
    headers.set("content-security-policy", "sandbox; default-src 'none'");
  }
  return headers;
}

/** Parse a single Range header into a Drive-forwardable value, or null. */
export function sanitizeDriveRangeHeader(
  value: string | null,
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!/^bytes=\d*-\d*(?:,\d*-\d*)*$/i.test(trimmed)) return null;
  return trimmed;
}
