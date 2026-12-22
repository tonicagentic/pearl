import { createHash } from "node:crypto";
import { get, put } from "@vercel/blob";
import JSZip from "jszip";
import { isSafeScopedArtifactPathname } from "../../agent/lib/artifacts.ts";
import { mimeTypeForPath } from "../design/file-preview.ts";
import {
  isEditableFileName, MAX_ARTIFACT_BYTES, validArtifactName, validUploadId,
} from "./artifact-upload.ts";

export function uploadPath(prefix: string | null | undefined, id: string, name: string) {
  if (!prefix || !validUploadId(id) || !validArtifactName(name)) return null;
  const pathname = `${prefix}uploads/${id}/${name}`;
  return isSafeScopedArtifactPathname(pathname, prefix) ? pathname : null;
}

// Inside the reserved artifacts namespace, but outside every principal's
// list/read prefix. A stale cancellation cannot delete a newer attempt.
export function stagingPrefix(prefix: string) {
  return `artifacts/staging/${createHash("sha256").update(prefix).digest("hex")}/`;
}

export function stagingPath(prefix: string, pathname: string, size: number, attempt: string) {
  const key = createHash("sha256").update(JSON.stringify([pathname, size])).digest("hex");
  return `${stagingPrefix(prefix)}${key}/${attempt}`;
}

/** Bound even a chunked body without a Content-Length. */
export async function readUpload(stream: ReadableStream<Uint8Array> | null, limit: number) {
  if (!stream) return null;
  const reader = stream.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return size ? Buffer.concat(chunks, size) : null;
  } finally {
    reader.releaseLock();
  }
}

/** Check actual file signatures, not picker MIME strings or Blob headers alone. */
export async function matchesArtifactType(name: string, bytes: Buffer): Promise<boolean> {
  if (!validArtifactName(name) || !bytes.length || bytes.length > MAX_ARTIFACT_BYTES) return false;
  if (isEditableFileName(name)) {
    if (bytes.includes(0)) return false;
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return true;
    } catch {
      return false;
    }
  }
  const start = bytes.subarray(0, 12);
  const signature = start.toString("hex");
  const ext = name.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "png": return signature.startsWith("89504e470d0a1a0a");
    case "jpg":
    case "jpeg": return signature.startsWith("ffd8ff");
    case "gif": return /^GIF8[79]a/.test(start.toString("latin1"));
    case "webp": return start.toString("latin1", 0, 4) === "RIFF" && start.toString("latin1", 8) === "WEBP";
    case "pdf": return signature.startsWith("255044462d");
    case "doc":
    case "xls":
    case "ppt": {
      if (!signature.startsWith("d0cf11e0a1b11ae1")) return false;
      const streams = { doc: ["WordDocument"], xls: ["Workbook", "Book"], ppt: ["PowerPoint Document"] };
      return streams[ext].some((stream) => bytes.includes(Buffer.from(`${stream}\0`, "utf16le")));
    }
    case "docx":
    case "xlsx":
    case "pptx": {
      if (!signature.startsWith("504b0304")) return false;
      // Inspect the ZIP directory only. Never inflate user-controlled entries.
      const main = { docx: "word/document.xml", xlsx: "xl/workbook.xml", pptx: "ppt/presentation.xml" };
      try {
        const zip = await JSZip.loadAsync(bytes);
        return !!zip.file("[Content_Types].xml") && !!zip.file(main[ext])
          && !zip.file(/(^|\/)vbaProject\.bin$/i).length;
      } catch {
        return false;
      }
    }
    default: return false;
  }
}

/** Never overwrite a later edit on an outbox retry or lost completion reply. */
export async function publishUpload(pathname: string, bytes: Buffer, signal: AbortSignal) {
  const contentType = mimeTypeForPath(pathname);
  try {
    const blob = await put(pathname, bytes, {
      access: "private", contentType, allowOverwrite: false, addRandomSuffix: false, abortSignal: signal,
    });
    return Response.json({ pathname, etag: blob.etag });
  } catch (error) {
    if (signal.aborted) throw error;
    const existing = await get(pathname, { access: "private", useCache: false, abortSignal: signal });
    if (existing?.statusCode !== 200) throw error;
    const previous = await readUpload(existing.stream, bytes.length);
    if (!previous?.equals(bytes)) {
      return Response.json({ error: "This upload has changed. Add it as a new file." }, { status: 409 });
    }
    return Response.json({ pathname, etag: existing.blob.etag });
  }
}
