/**
 * Thin read-only Google Drive REST v3 helpers for quick chat and durable agent tools.
 * Tokens come from Vercel Connect via getDriveUserToken — never stored here.
 */

import { getDriveUserToken } from "@/lib/connections/tokens";
import {
  demoFixtureForUser,
  demoFixtureToken,
  fixtureFromDemoToken,
} from "@/lib/demo/integration-fixtures";
import { parsePdfAttachment } from "@/lib/attachments/pdf";
import {
  isDriveAudioMime,
  isDriveFileId,
  isDrivePdfMime,
} from "@/lib/drive/file-ref";
import {
  DRIVE_PDF_READ_MAX_BYTES,
  DRIVE_PROXY_MAX_BYTES,
  driveFileExceedsCap,
  isDriveFolderMime,
  isGoogleAppsMime,
} from "@/lib/drive/proxy";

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
const DRIVE_MEDIA_TIMEOUT_MS = 60_000;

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

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function driveFetch(
  token: string,
  path: string,
  init?: RequestInit & { readonly timeoutMs?: number },
): Promise<Response> {
  const { timeoutMs, ...rest } = init ?? {};
  const res = await fetch(`https://www.googleapis.com/drive/v3/${path}`, {
    ...rest,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(rest.headers ?? {}),
    },
    signal: rest.signal ?? AbortSignal.timeout(timeoutMs ?? 20_000),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500);
    throw new Error(
      `Drive ${rest.method ?? "GET"} ${path} → ${res.status}` +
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
  accountId?: string | null,
): Promise<
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly error: string }
> {
  const demo = await demoFixtureForUser(userId);
  if (
    demo?.integrations.some((integration) => integration.id === "google-drive")
  ) {
    return { ok: true, token: demoFixtureToken(demo.id) };
  }
  try {
    const token = await getDriveUserToken(userId, accountId);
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

export function buildDriveListQuery(options?: {
  readonly query?: string | null;
  readonly folderId?: string | null;
}): string {
  const filters = ["trashed = false"];
  const folderId = options?.folderId?.trim();
  if (folderId) {
    if (!isDriveFileId(folderId)) {
      throw new Error("Invalid Drive folder id.");
    }
    filters.push(`'${escapeDriveQueryValue(folderId)}' in parents`);
  }
  const term = options?.query?.trim();
  if (term) {
    const escaped = escapeDriveQueryValue(term);
    filters.push(`(name contains '${escaped}' or fullText contains '${escaped}')`);
  }
  return filters.join(" and ");
}

export async function listDriveFiles(
  token: string,
  options?: {
    readonly query?: string | null;
    readonly folderId?: string | null;
    readonly maxResults?: number | null;
  },
): Promise<DriveFileSummary[]> {
  const demo = fixtureFromDemoToken(token);
  if (demo) {
    const query = options?.query?.trim().toLowerCase();
    return demo.driveFiles
      .filter(
        (file) =>
          !query ||
          file.name.toLowerCase().includes(query) ||
          file.content.toLowerCase().includes(query),
      )
      .slice(0, options?.maxResults ?? 15)
      .map((file) => ({
        id: file.id,
        name: file.name,
        mimeType: file.name.toLowerCase().endsWith(".pdf")
          ? "application/pdf"
          : "application/vnd.google-apps.document",
        modifiedTime: file.modifiedTime,
        webViewLink: null,
        size: String(Buffer.byteLength(file.content)),
        owner: demo.identity.displayName,
      }));
  }
  const pageSize = Math.min(Math.max(options?.maxResults ?? 15, 1), 50);
  const q = buildDriveListQuery(options);

  const params = new URLSearchParams({
    pageSize: String(pageSize),
    orderBy: "modifiedTime desc",
    q,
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
  const demo = fixtureFromDemoToken(token);
  if (demo) {
    const file = demo.driveFiles.find((candidate) => candidate.id === fileId);
    if (!file) throw new Error("Demo Drive file not found.");
    return {
      id: file.id,
      name: file.name,
      mimeType: file.name.toLowerCase().endsWith(".pdf")
        ? "application/pdf"
        : "application/vnd.google-apps.document",
      modifiedTime: file.modifiedTime,
      webViewLink: null,
      size: String(Buffer.byteLength(file.content)),
      owner: demo.identity.displayName,
    };
  }
  if (!isDriveFileId(fileId)) {
    throw new Error("Invalid Drive file id.");
  }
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

export async function downloadDriveFileBytes(
  token: string,
  fileId: string,
  options?: { readonly maxBytes?: number },
): Promise<{ readonly file: DriveFileSummary; readonly bytes: Uint8Array }> {
  const file = await getDriveFileMetadata(token, fileId);
  if (isDriveFolderMime(file.mimeType)) {
    throw new Error("Drive folders cannot be downloaded.");
  }
  if (isGoogleAppsMime(file.mimeType)) {
    throw new Error("Google Docs, Sheets, and Slides must be exported as text.");
  }
  const maxBytes = options?.maxBytes ?? DRIVE_PROXY_MAX_BYTES;
  if (driveFileExceedsCap(file.size, maxBytes)) {
    throw new Error(`Drive file is larger than ${maxBytes} bytes.`);
  }
  const params = new URLSearchParams({
    alt: "media",
    supportsAllDrives: "true",
  });
  const res = await driveFetch(
    token,
    `files/${encodeURIComponent(fileId)}?${params.toString()}`,
    { timeoutMs: DRIVE_MEDIA_TIMEOUT_MS },
  );
  const buffer = new Uint8Array(await res.arrayBuffer());
  if (buffer.byteLength > maxBytes) {
    throw new Error(`Drive file is larger than ${maxBytes} bytes.`);
  }
  return { file, bytes: buffer };
}

/**
 * Open a Drive media response for the authenticated proxy.
 * Caller must stream or discard the body. Range is forwarded when present.
 */
export async function openDriveFileMedia(
  token: string,
  file: DriveFileSummary,
  options?: { readonly range?: string | null },
): Promise<Response> {
  const params = new URLSearchParams({
    alt: "media",
    supportsAllDrives: "true",
  });
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (options?.range) headers.Range = options.range;
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?${params.toString()}`,
    {
      headers,
      signal: AbortSignal.timeout(DRIVE_MEDIA_TIMEOUT_MS),
    },
  );
  if (!res.ok && res.status !== 206) {
    const detail = (await res.text()).slice(0, 500);
    throw new Error(
      `Drive GET media ${file.id} → ${res.status}` +
        (res.status === 403
          ? " (check Drive API enablement or reconnect Google Drive in Settings)"
          : "") +
        `: ${detail}`,
    );
  }
  return res;
}

export async function exportDriveFileText(
  token: string,
  file: DriveFileSummary,
): Promise<string> {
  const exportMime = GOOGLE_EXPORT_MIME[file.mimeType] ?? "text/plain";
  const params = new URLSearchParams({ mimeType: exportMime });
  const res = await driveFetch(
    token,
    `files/${encodeURIComponent(file.id)}/export?${params.toString()}`,
    { timeoutMs: DRIVE_MEDIA_TIMEOUT_MS },
  );
  return res.text();
}

export async function readDriveFileContent(
  token: string,
  fileId: string,
): Promise<DriveFileContentResult> {
  const demo = fixtureFromDemoToken(token);
  if (demo) {
    const record = demo.driveFiles.find((candidate) => candidate.id === fileId);
    if (!record) throw new Error("Demo Drive file not found.");
    const file = await getDriveFileMetadata(token, fileId);
    return {
      file,
      content: record.content,
      contentNote: "Simulated demo file.",
      truncated: false,
    };
  }
  const file = await getDriveFileMetadata(token, fileId);

  const exportMime = GOOGLE_EXPORT_MIME[file.mimeType];
  if (exportMime) {
    const rawText = await exportDriveFileText(token, file);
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

  if (isReadableTextMime(file.mimeType) || /\.mdx?$/i.test(file.name)) {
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

  if (isDrivePdfMime(file.mimeType, file.name)) {
    if (driveFileExceedsCap(file.size, DRIVE_PDF_READ_MAX_BYTES)) {
      return {
        file,
        content: null,
        contentNote: `PDF is larger than ${DRIVE_PDF_READ_MAX_BYTES} bytes; metadata returned only. The chat UI can still preview it.`,
        truncated: false,
      };
    }
    const { bytes } = await downloadDriveFileBytes(token, fileId, {
      maxBytes: DRIVE_PDF_READ_MAX_BYTES,
    });
    const parsed = await parsePdfAttachment(Buffer.from(bytes));
    if (!parsed.ok) {
      return {
        file,
        content: null,
        contentNote: parsed.message,
        truncated: false,
      };
    }
    return {
      file,
      content: parsed.bounded,
      contentNote: parsed.truncated
        ? `Extracted PDF text (${parsed.pageCount} pages, truncated).`
        : `Extracted PDF text (${parsed.pageCount} pages).`,
      truncated: parsed.truncated,
    };
  }

  if (isDriveAudioMime(file.mimeType, file.name)) {
    return {
      file,
      content: null,
      contentNote:
        "Audio file. The chat UI can play it. Call transcribe_drive_audio to transcribe lyrics or speech.",
      truncated: false,
    };
  }

  return {
    file,
    content: null,
    contentNote: `Binary or non-text Drive item (${file.mimeType}); metadata returned only.`,
    truncated: false,
  };
}
