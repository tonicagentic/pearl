import { onlineManager, type QueryClient } from "@tanstack/react-query";
import type { DocumentPickerAsset } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { isTextArtifactName, MAX_INLINE_ARTIFACT_BYTES, uploadProblem } from "../../lib/library/artifact-upload";
import { uploadArtifact } from "./artifacts-client";
import { getAuthCookie } from "./eve-transport";
import { authedJson } from "./http";
import { deleteTempFileSafe } from "./local-data-wipe";
import { currentStore } from "./offline/store";

const endpoint = "/api/artifacts/upload";
type Ticket = {
  attempt: string;
  putUrl: string;
  cancelUrl: string;
  headers: Record<string, string>;
};

export function releasePickedFile(asset: DocumentPickerAsset) {
  if (Platform.OS === "web") {
    if (asset.uri.startsWith("blob:")) URL.revokeObjectURL(asset.uri);
    return;
  }
  // Never unlink a document provider's original or a caller-owned file.
  const prefix = `${Paths.cache.uri.replace(/\/$/, "")}/DocumentPicker/`;
  if (asset.uri.startsWith(prefix) && !asset.uri.slice(prefix.length).includes("/")) {
    deleteTempFileSafe(asset.uri);
  }
}

export function uploadScope() {
  const store = currentStore();
  const credential = getAuthCookie();
  return () => store === currentStore() && credential === getAuthCookie();
}

// Browser File is itself disk-backed. Don't materialize its contents in JS.
function sendWeb(file: Blob, ticket: Ticket, signal: AbortSignal, report: (n: number) => void) {
  return new Promise<number>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", ticket.putUrl);
    for (const [key, value] of Object.entries(ticket.headers)) xhr.setRequestHeader(key, value);
    const abort = () => xhr.abort();
    xhr.upload.onprogress = (event) => report(event.loaded);
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = xhr.onabort = () => reject(new Error("Transfer interrupted. Retry the upload."));
    xhr.onloadend = () => signal.removeEventListener("abort", abort);
    signal.addEventListener("abort", abort, { once: true });
    xhr.send(file);
  });
}

export async function uploadPickedFile(
  asset: DocumentPickerAsset, id: string, client: QueryClient,
  signal: AbortSignal, progress: (percent: number) => void,
): Promise<string> {
  const active = uploadScope();
  function check() {
    if (!active() || signal.aborted) throw new Error("Upload cancelled.");
  }
  check();
  const { name } = asset;
  const file = asset.file ? undefined : new File(asset.uri);
  const size = asset.file?.size ?? file?.size ?? asset.size ?? 0;
  const problem = uploadProblem(name, size);
  if (problem) throw new Error(problem);
  if (size <= MAX_INLINE_ARTIFACT_BYTES) {
    const bytes = asset.file ? new Uint8Array(await asset.file.arrayBuffer()) : await file!.bytes();
    check();
    if (bytes.length !== size) throw new Error("The file changed. Choose it again.");
    if (isTextArtifactName(name)) {
      const text = new TextDecoder().decode(bytes);
      if (bytes.includes(0) || text.includes("\uFFFD") && !new TextEncoder().encode(text).every((b, i) => b === bytes[i])) {
        throw new Error("Choose a UTF-8 text file.");
      }
    }
    progress(75);
    return uploadArtifact(name, bytes, client, id, signal);
  }

  if (!onlineManager.isOnline()) throw new Error("Connect to upload files larger than 3 MB, then retry.");
  const metadata = { id, name, size };
  const ticket = await authedJson<Ticket>(endpoint, {
    method: "POST", signal, json: { ...metadata, action: "prepare" },
  });
  try {
    check();
    const report = (bytes: number) => progress(Math.min(94, Math.floor(94 * bytes / size)));
    // Never put an app bearer token on a Blob request or persist its signed URL.
    const status = asset.file
      ? await sendWeb(asset.file, ticket, signal, report)
      : (await file!.upload(ticket.putUrl, {
        httpMethod: "PUT", signal, headers: ticket.headers, mimeType: ticket.headers["content-type"],
        sessionType: "foreground", onProgress: ({ bytesSent }) => report(bytesSent),
      })).status;
    check();
    if (status < 200 || status >= 300) throw new Error("Transfer failed. Retry to get a fresh upload link.");
    progress(95);
    const result = await authedJson<{ pathname: string }>(endpoint, {
      method: "POST", signal, json: { ...metadata, action: "complete", attempt: ticket.attempt },
    });
    check();
    void client.invalidateQueries({ queryKey: ["library"] });
    return result.pathname;
  } catch (cause) {
    void fetch(ticket.cancelUrl, {
      method: "DELETE", credentials: "omit", headers: { "x-api-version": "12" },
    }).catch(() => undefined);
    throw cause;
  }
}
