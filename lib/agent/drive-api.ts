/**
 * Thin read-only Google Drive REST v3 helpers for quick chat and durable agent tools.
 * Tokens come from Vercel Connect via getDriveUserToken — never stored here.
 */

import { getDriveUserToken } from "@/lib/connections/tokens";

export type DriveFileSummary = {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly modifiedTime: string | null;
  readonly webViewLink: string | null;
  readonly size: string | null;
  readonly owner: string | null;
};

export type DriveFileContentResult = {
  readonly file: DriveFileSummary;
  readonly content: string | null;
  readonly contentNote: string | null;
  readonly truncated: boolean;
};

const MAX_TEXT_CHARS = 16_000;

const GOOGLE_EXPORT_MIME: Readonly<Record<string, string>> = {
  "application/vnd.google-apps.document": "text/plain",
  "application/vnd.google-apps.spreadsheet": "text/csv",
  "application/vnd.google-apps.presentation": "text/plain",
};

function isReadableTextMime(mimeType: string): boolean {
  return (
    mimeType.startsWith("text/") ||
    mimeType === "application/json" ||
    mimeType === "application/xml" ||
    mimeType === "application/javascript" ||
    mimeType === "application/typescript" ||
    mimeType === "application/x-yaml"
  );
}

async function driveFetch(
  token: string,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const res = await fetch(`https://www.googleapis.com/drive/v3/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500);
    throw new Error(
      `Drive ${init?.method ?? "GET"} ${path} → ${res.status}` +
        (res.status === 403
          ? " (check Drive API enablement or reconnect Google Drive in Settings)"
          : "") +
        `: ${detail}`,
    );
  }
  return res;
}

type RawDriveFile = {
  readonly id?: string;
  readonly name?: string;
  readonly mimeType?: string;
  readonly modifiedTime?: string;
  readonly webViewLink?: string;
  readonly size?: string;
  readonly owners?: ReadonlyArray<{
    readonly displayName?: string;
    readonly emailAddress?: string;
  }>;
};

function summarizeDriveFile(raw: RawDriveFile): DriveFileSummary {
  const firstOwner = raw.owners?.[0];
  return {
    id: raw.id ?? "",
    name: raw.name ?? "(Untitled)",
    mimeType: raw.mimeType ?? "application/octet-stream",
    modifiedTime: raw.modifiedTime ?? null,
    webViewLink: raw.webViewLink ?? null,
    size: raw.size ?? null,
    owner: firstOwner?.displayName ?? firstOwner?.emailAddress ?? null,
  };
}

export async function resolveDriveToken(
  userId: string,
): Promise<
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly error: string }
> {
  try {
    const token = await getDriveUserToken(userId);
    return { ok: true, token };
  } catch (cause) {
    return {
      ok: false,
      error:
        cause instanceof Error
          ? cause.message
          : "Google Drive is not connected. Connect Google Drive in Settings → Connections.",
    };
  }
}

export async function listDriveFiles(
  token: string,
  options?: {
    readonly query?: string | null;
    readonly maxResults?: number | null;
  },
): Promise<DriveFileSummary[]> {
  const pageSize = Math.min(Math.max(options?.maxResults ?? 15, 1), 50);
  const filters = ["trashed = false"];
  const term = options?.query?.trim();
  if (term) {
    const escaped = term.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    filters.push(`(name contains '${escaped}' or fullText contains '${escaped}')`);
  }

  const params = new URLSearchParams({
    pageSize: String(pageSize),
    orderBy: "modifiedTime desc",
    q: filters.join(" and "),
    fields:
      "files(id,name,mimeType,modifiedTime,webViewLink,size,owners(displayName,emailAddress))",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });

  const res = await driveFetch(token, `files?${params.toString()}`);
  const body = (await res.json()) as { readonly files?: RawDriveFile[] };
  return (body.files ?? []).map(summarizeDriveFile);
}

export async function getDriveFileMetadata(
  token: string,
  fileId: string,
): Promise<DriveFileSummary> {
  const params = new URLSearchParams({
    fields:
      "id,name,mimeType,modifiedTime,webViewLink,size,owners(displayName,emailAddress)",
    supportsAllDrives: "true",
  });
  const res = await driveFetch(
    token,
    `files/${encodeURIComponent(fileId)}?${params.toString()}`,
  );
  const body = (await res.json()) as RawDriveFile;
  return summarizeDriveFile(body);
}

export async function readDriveFileContent(
  token: string,
  fileId: string,
): Promise<DriveFileContentResult> {
  const file = await getDriveFileMetadata(token, fileId);

  const exportMime = GOOGLE_EXPORT_MIME[file.mimeType];
  if (exportMime) {
    const params = new URLSearchParams({ mimeType: exportMime });
    const res = await driveFetch(
      token,
      `files/${encodeURIComponent(fileId)}/export?${params.toString()}`,
    );
    const rawText = await res.text();
    const truncated = rawText.length > MAX_TEXT_CHARS;
    return {
      file,
      content: truncated ? rawText.slice(0, MAX_TEXT_CHARS) : rawText,
      contentNote: truncated
        ? `Exported as ${exportMime} (truncated to ${MAX_TEXT_CHARS} characters).`
        : `Exported as ${exportMime}.`,
      truncated,
    };
  }

  if (isReadableTextMime(file.mimeType)) {
    const params = new URLSearchParams({
      alt: "media",
      supportsAllDrives: "true",
    });
    const res = await driveFetch(
      token,
      `files/${encodeURIComponent(fileId)}?${params.toString()}`,
    );
    const rawText = await res.text();
    const truncated = rawText.length > MAX_TEXT_CHARS;
    return {
      file,
      content: truncated ? rawText.slice(0, MAX_TEXT_CHARS) : rawText,
      contentNote: truncated
        ? `Truncated to ${MAX_TEXT_CHARS} characters.`
        : null,
      truncated,
    };
  }

  return {
    file,
    content: null,
    contentNote: `Binary or non-text Drive item (${file.mimeType}); metadata returned only.`,
    truncated: false,
  };
}
