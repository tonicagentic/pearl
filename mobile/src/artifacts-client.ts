import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform, Share } from "react-native";
import { useMemo, useSyncExternalStore } from "react";

import { artifactKindFromBasename, type ArtifactKind } from "../../lib/library/artifact-kind";
import {
  isEditableFileName, isNativeDocument, isTextArtifactName as isTextArtifact,
  MAX_EDITABLE_CHARS, MAX_INLINE_ARTIFACT_BYTES, uploadProblem,
} from "../../lib/library/artifact-upload";
import { presentNativeFile } from "./preview-workspace-file";
import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { authedFetch, authedJson, authedVoid, HttpError, isTransportFailure } from "./http";
import { deleteTempFileSafe } from "./local-data-wipe";
import { imageDataUri } from "./media-disk-cache";
import { enqueueAction, hasPendingAction, queuedActions, registerAction } from "./offline/actions";
import { cacheBytes, fileInfo, FILE_UNAVAILABLE, forgetBytes, pinCachedFile, readCachedBytes } from "./offline/file-cache";
import { currentStore, getBytes, getLocal, hasStore, listLocal, putLocal, removeLocal, subscribeLocal, transaction } from "./offline/store";

export type ArtifactDto = {
  readonly pathname: string;
  readonly basename: string;
  readonly size: number;
  readonly uploadedAt: string;
  readonly kind: ArtifactKind;
};

export type ProjectArtifactLinkDto = {
  readonly pathname: string;
  readonly projectId: string;
  readonly projectName: string;
  readonly title: string;
};

export type ArtifactsPayload = {
  readonly artifacts: readonly ArtifactDto[];
  readonly projectLinks: readonly ProjectArtifactLinkDto[];
};

const entity = (path: string) => `artifact:${path}`;
const bodyKey = (path: string) => `artifact-text:${path}`;
const rowKey = (path: string) => `artifact-row:${path}`;
const resolve = (path: string) => path.startsWith("temp:") ? getLocal<string>(`alias:${path}`) ?? path : path;
type TextCopy = { content: string; version?: string };
const versionKey = (path: string) => `artifact-etag:${path}`;
const receiptKey = (path: string) => `artifact-receipt:${path}`;
type Receipt = { id: string; etag: string };

// Keep the editor's base separate from the background replica. Sync may
// discover a newer version while the user is still typing against the old one.
let editorStore: ReturnType<typeof currentStore>;
const editorBases = new Map<string, string>();
function bases() {
  if (editorStore !== currentStore()) {
    editorBases.clear();
    editorStore = currentStore();
  }
  return editorBases;
}

export function rememberArtifactVersion(path: string, etag: string) {
  const pathname = resolve(path);
  if (!etag || etag === "*") throw new Error("Reopen this file to get its current version.");
  bases().set(pathname, etag);
  if (hasStore()) putLocal(versionKey(pathname), etag);
}

export { isTextArtifact };

export function artifactAuthHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return credential ? { authorization: `Bearer ${credential}` } : {};
}

export function artifactContentUrl(pathname: string, options?: { readonly download?: boolean }) {
  const params = new URLSearchParams({ pathname });
  if (options?.download) params.set("download", "1");
  return `${AGENT_URL}/api/artifacts/content?${params}`;
}

export function localLibrary(): ArtifactsPayload {
  const pendingProjects = new Set(queuedActions().flatMap(({ op }) =>
    op.kind === "registered" && op.entity.startsWith("project:") ? [op.entity.slice(8)] : []));
  let projectLinks = getLocal<ProjectArtifactLinkDto[]>("artifact-links") ?? [];
  if (pendingProjects.size) {
    const current = getLocal<{ data: ArtifactsPayload }>('query:["library"]');
    if (current) projectLinks = [
      ...current.data.projectLinks.filter((link) => pendingProjects.has(link.projectId)),
      ...projectLinks.filter((link) => !pendingProjects.has(link.projectId)),
    ];
  }
  return {
    artifacts: listLocal<ArtifactDto>("artifact-row:").map(({ value }) => value),
    projectLinks,
  };
}

function pendingFiles() {
  return queuedActions().flatMap(({ op }) =>
    op.kind === "registered" && op.entity.startsWith("artifact:") ? [op.entity] : []);
}

function forgetArtifact(path: string) {
  removeLocal(rowKey(path));
  removeLocal(bodyKey(path));
  removeLocal(versionKey(path));
  removeLocal(receiptKey(path));
  bases().delete(path);
  forgetBytes(entity(path));
}

export async function listArtifacts(options?: { signal?: AbortSignal }): Promise<ArtifactsPayload> {
  const store = currentStore();
  if (!onlineManager.isOnline() && store) return localLibrary();
  const pending = new Set(pendingFiles());
  const data = await authedJson<ArtifactsPayload>("/api/artifacts", { signal: options?.signal });
  const artifacts = data.artifacts.map((row) => ({
    ...row, kind: row.kind ?? artifactKindFromBasename(row.basename),
  }));
  const projectLinks = data.projectLinks ?? [];
  if (store !== currentStore() || options?.signal?.aborted) throw new Error("Download cancelled.");
  if (!store) return { artifacts, projectLinks };
  for (const id of pending) {
    const pathname = id.slice("artifact:".length);
    pending.add(entity(resolve(pathname)));
  }
  for (const id of pendingFiles()) pending.add(id);
  transaction(() => {
    const paths = new Set(artifacts.map((item) => item.pathname));
    for (const { value: { pathname } } of listLocal<ArtifactDto>("artifact-row:")) {
      if (!paths.has(pathname) && !pending.has(entity(pathname))) forgetArtifact(pathname);
    }
    for (const item of artifacts) {
      if (!pending.has(entity(item.pathname))) putLocal(rowKey(item.pathname), item, item.basename);
    }
    putLocal("artifact-links", projectLinks.filter((link) => getLocal(rowKey(link.pathname))));
  });
  return localLibrary();
}

export function localArtifactText(pathname: string) {
  return getLocal<TextCopy>(bodyKey(resolve(pathname)))?.content;
}

export function cacheArtifactText(pathname: string, content: string, version?: string) {
  putLocal(bodyKey(pathname), { content, version }, `${pathname} ${content}`);
}

/** Apply an acknowledged chat edit or Undo, without enqueueing an autosave. */
export function cacheConfirmedArtifactText(path: string, content: string, etag: string) {
  const pathname = resolve(path);
  if (!hasStore()) return rememberArtifactVersion(pathname, etag);
  if (hasPendingAction(entity(pathname))) throw new Error("Sync pending edits before applying this change.");
  transaction(() => {
    rememberArtifactVersion(pathname, etag);
    updateTextRow(pathname, content);
  });
}

function updateTextRow(pathname: string, content: string) {
  const row = getLocal<ArtifactDto>(rowKey(pathname));
  const uploadedAt = new Date().toISOString();
  cacheArtifactText(pathname, content, uploadedAt);
  if (row) putLocal(rowKey(pathname), {
    ...row, uploadedAt, size: new TextEncoder().encode(content).length,
  }, row.basename);
}

export function artifactOfflineState(path: string) {
  const pathname = resolve(path);
  const info = fileInfo(entity(pathname));
  return {
    available: Boolean(info) || localArtifactText(pathname) !== undefined,
    pinned: info?.pinned ?? false,
  };
}

async function download(pathname: string, signal?: AbortSignal) {
  if (!onlineManager.isOnline()) throw new Error(FILE_UNAVAILABLE);
  try {
    const response = await authedFetch(artifactContentUrl(pathname), { signal });
    if (!response.ok) throw new HttpError("Could not download this file.", response.status, null);
    return response;
  } catch (error) {
    if (isTransportFailure(error)) throw new Error(FILE_UNAVAILABLE);
    throw error;
  }
}

// The offline sync worker supplies its lifecycle signal; the editor opens
// without one. Byte exports also opt out of changing the editor's base.
export async function fetchArtifactText(path: string, signal?: AbortSignal, background = !!signal): Promise<string> {
  const store = currentStore();
  const pathname = resolve(path);
  if (!isTextArtifact(pathname)) throw new Error("This file is not a text document.");
  const version = getLocal<ArtifactDto>(rowKey(pathname))?.uploadedAt;
  const cached = getLocal<TextCopy>(bodyKey(pathname));
  const cachedEtag = getLocal<string>(versionKey(pathname));
  function opened(content: string, etag?: string) {
    if (!background) {
      if (etag) bases().set(pathname, etag);
      else bases().set(pathname, "");
    }
    return content;
  }
  if (cached && (!onlineManager.isOnline() || (cached.version === version && cachedEtag) || hasPendingAction(entity(pathname)))) {
    return opened(cached.content, cachedEtag);
  }
  let content: string;
  let etag: string | undefined;
  try {
    const response = await download(pathname, signal);
    content = await response.text();
    etag = response.headers.get("etag") ?? undefined;
  } catch (error) {
    if (cached && error instanceof Error && error.message === FILE_UNAVAILABLE && store === currentStore()) return opened(cached.content, cachedEtag);
    throw error;
  }
  if (signal?.aborted || store !== currentStore()) throw new Error("Download cancelled.");
  if (store) {
    if (hasPendingAction(entity(pathname)) || getLocal<ArtifactDto>(rowKey(pathname))?.uploadedAt !== version
      || getLocal(versionKey(pathname)) !== cachedEtag) {
      const newer = localArtifactText(pathname);
      if (newer === undefined) throw new Error("File changed. Try again.");
      return opened(newer, getLocal<string>(versionKey(pathname)));
    }
    transaction(() => {
      if (etag) putLocal(versionKey(pathname), etag);
      else removeLocal(versionKey(pathname));
      cacheArtifactText(pathname, content, version);
    });
  }
  return opened(content, etag);
}

type SaveText = { pathname: string; content: string; etag?: string; after?: string };
async function putText(input: SaveText, id?: string) {
  const store = currentStore();
  const pathname = resolve(input.pathname);
  const receipt = getLocal<Receipt>(receiptKey(pathname));
  if (id && receipt?.id === id) return;
  // Follow only an acknowledged write we explicitly depended on, never an
  // arbitrary newer ETag fetched during sync or a chat edit.
  const etag = input.after ? (receipt?.id === input.after ? receipt.etag : undefined) : input.etag;
  if (!etag || etag === "*") throw new HttpError("Reopen this file before saving. Its version is missing.", 409, null);
  const response = await authedFetch("/api/artifacts/content", {
    method: "PUT", headers: { "if-match": etag }, json: { pathname, content: input.content },
  });
  if (!response.ok) {
    const message = response.status === 409 || response.status === 412
      ? "This file changed elsewhere. Review your draft before saving again."
      : "Could not save this file.";
    throw new HttpError(message, response.status, null);
  }
  if (store !== currentStore()) throw new Error("Account changed.");
  const updated = response.headers.get("etag");
  if (!updated) throw new Error("Could not confirm the saved version. Reopen this file.");
  if (!store || !id) return rememberArtifactVersion(pathname, updated);
  transaction(() => {
    putLocal(receiptKey(pathname), { id, etag: updated });
    rememberArtifactVersion(pathname, updated);
  });
}
registerAction<SaveText>("artifact.save", putText);

export async function saveArtifactText(path: string, content: string) {
  const pathname = resolve(path);
  if (!isEditableFileName(pathname)) throw new Error("This file is read-only.");
  if (content.length > MAX_EDITABLE_CHARS) throw new Error("Content must be 202,000 characters or fewer.");
  const prior = queuedActions().findLast(({ op }) => op.kind === "registered"
    && op.entity === entity(pathname) && (op.action === "artifact.upload" || op.action === "artifact.save"));
  const etag = bases().get(pathname) ?? getLocal<string>(versionKey(pathname));
  if (!prior && !etag) throw new Error("Reopen this file online before saving. Its version is missing.");
  const input: SaveText = { pathname, content, ...(prior ? { after: prior.queueId } : { etag }) };
  if (!hasStore()) return putText(input);
  transaction(() => {
    enqueueAction("artifact.save", entity(pathname), input);
    updateTextRow(pathname, content);
  });
}

async function deleteRemote({ pathname }: { pathname: string }) {
  try {
    await authedVoid("/api/artifacts", { method: "DELETE", json: { pathname } });
  } catch (error) {
    if (!(error instanceof HttpError && error.status === 404)) throw error;
  }
}
registerAction("artifact.delete", async (input: { pathname: string }) => {
  const store = currentStore();
  await deleteRemote(input);
  if (store && currentStore() === store) transaction(() => forgetArtifact(input.pathname));
});

export async function deleteArtifact(path: string): Promise<void> {
  const pathname = resolve(path);
  if (!hasStore()) return deleteRemote({ pathname });
  transaction(() => {
    enqueueAction("artifact.delete", entity(pathname), { pathname });
    removeLocal(rowKey(pathname));
    putLocal("artifact-links", localLibrary().projectLinks.filter((row) => row.pathname !== pathname));
    // Keep the bytes until prior uploads and this deletion are acknowledged.
  });
}

export async function artifactBytes(path: string, signal?: AbortSignal, pin?: boolean) {
  const pathname = resolve(path);
  const store = currentStore();
  const row = getLocal<ArtifactDto>(rowKey(pathname));
  const version = row?.uploadedAt;
  const id = entity(pathname);
  // Preserve the original bytes of oversized files instead of re-encoding
  // them via the editable text replica when the user selects Share / Open.
  if (isTextArtifact(pathname) && (!row || row.size <= MAX_EDITABLE_CHARS * 4)) {
    return new TextEncoder().encode(await fetchArtifactText(pathname, signal, true));
  }
  const info = fileInfo(id);
  const hit = info && readCachedBytes(id);
  if (hit && (!onlineManager.isOnline() || info.version === version || hasPendingAction(id))) {
    if (pin) pinCachedFile(id, true);
    return hit;
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await (await download(pathname, signal)).arrayBuffer());
  } catch (error) {
    if (hit && error instanceof Error && error.message === FILE_UNAVAILABLE && store === currentStore() && !signal) {
      if (pin) pinCachedFile(id, true);
      return hit;
    }
    throw error;
  }
  if (signal?.aborted || store !== currentStore()) throw new Error("Download cancelled.");
  if (store && !hasPendingAction(id) && getLocal<ArtifactDto>(rowKey(pathname))?.uploadedAt === version) {
    cacheBytes(id, bytes, version, pin);
  }
  return bytes;
}

export async function keepArtifactOffline(path: string, pinned: boolean) {
  if (!hasStore()) throw new Error("Offline storage is unavailable.");
  if (pinned) await artifactBytes(path, undefined, true);
  else pinCachedFile(entity(resolve(path)), false);
}

type Upload = { pathname: string; id: string; name: string };
async function postUpload({ id, name }: Upload, bytes: Uint8Array, signal?: AbortSignal) {
  return authedJson<{ pathname: string; etag: string }>(`/api/artifacts?${new URLSearchParams({ id, name })}`, {
    method: "POST", body: bytes.slice().buffer, signal,
    headers: { "content-type": "application/octet-stream" },
  });
}

registerAction<Upload>("artifact.upload", async (input, mutationId, client) => {
  const store = currentStore();
  const tempId = input.pathname;
  const uploaded = resolve(tempId);
  if (uploaded !== tempId) return { tempId, serverId: uploaded };
  const bytes = readCachedBytes(entity(tempId));
  if (!bytes) throw new Error("Missing upload data.");
  const { pathname: serverId, etag } = await postUpload(input, bytes);
  if (currentStore() !== store) return;
  transaction(() => {
    const row = getLocal<ArtifactDto>(rowKey(tempId));
    const content = localArtifactText(tempId);
    const pinned = fileInfo(entity(tempId))?.pinned;
    forgetArtifact(tempId);
    putLocal(`alias:${tempId}`, serverId);
    if (row) {
      putLocal(rowKey(serverId), { ...row, pathname: serverId }, row.basename);
      if (content !== undefined) {
        cacheArtifactText(serverId, content, row.uploadedAt);
        if (etag) {
          rememberArtifactVersion(serverId, etag);
          putLocal(receiptKey(serverId), { id: mutationId, etag });
        }
      }
      else cacheBytes(entity(serverId), bytes, row.uploadedAt, pinned);
    }
  });
  client.setQueryData(["library"], localLibrary());
  return { tempId, serverId };
});

export async function uploadArtifact(name: string, bytes: Uint8Array, client: QueryClient, id: string = randomUUID(), signal?: AbortSignal) {
  const problem = uploadProblem(name, bytes.length);
  if (problem) throw new Error(problem);
  if (bytes.length > MAX_INLINE_ARTIFACT_BYTES) throw new Error("Use a direct upload for files over 3 MB.");
  if (signal?.aborted) throw new Error("Upload cancelled.");
  const pathname = `temp:${id}/${name}`;
  const upload = { id, name, pathname };
  if (!hasStore()) {
    const result = await postUpload(upload, bytes, signal);
    void client.invalidateQueries({ queryKey: ["library"] });
    return result.pathname;
  }
  const row: ArtifactDto = {
    pathname, basename: name, kind: artifactKindFromBasename(name),
    size: bytes.length, uploadedAt: new Date().toISOString(),
  };
  transaction(() => {
    enqueueAction("artifact.upload", entity(pathname), upload);
    putLocal(rowKey(pathname), row, name);
    cacheBytes(entity(pathname), bytes, row.uploadedAt);
    if (isTextArtifact(name)) cacheArtifactText(pathname, new TextDecoder().decode(bytes), row.uploadedAt);
  });
  client.setQueryData(["library"], localLibrary());
  return pathname;
}

export async function downloadArtifactToCache(item: Pick<ArtifactDto, "pathname" | "basename">): Promise<File> {
  const bytes = await artifactBytes(item.pathname);
  const name = item.basename.replace(/[/\\?%*:|"<>]/g, "_");
  const file = new File(Paths.cache, `pearl-share-${randomUUID()}-${name}`);
  try {
    file.create();
    file.writeSync(bytes);
    return file;
  } catch (error) {
    deleteTempFileSafe(file);
    throw error;
  }
}

async function shareFile(file: File, basename: string) {
  if (Platform.OS === "ios") await Share.share({ url: file.uri, title: basename });
  else if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { dialogTitle: basename });
  else throw new Error("Sharing is unavailable on this device.");
}

export async function previewArtifact(item: Pick<ArtifactDto, "pathname" | "basename">) {
  if (!isNativeDocument(item.basename)) return shareArtifact(item);
  const file = await downloadArtifactToCache(item);
  if (await presentNativeFile(file, item.basename)) return;
  try {
    await shareFile(file, item.basename);
  } finally {
    deleteTempFileSafe(file);
  }
}

export async function shareArtifact(item: Pick<ArtifactDto, "pathname" | "basename">) {
  const file = await downloadArtifactToCache(item);
  try {
    await shareFile(file, item.basename);
  } finally {
    deleteTempFileSafe(file);
  }
}

export function useArtifactImageUri(path: string, version?: string) {
  const storedVersion = useSyncExternalStore(subscribeLocal, () => {
    const info = fileInfo(entity(resolve(path)));
    return info ? info.version ?? "local" : undefined;
  }, () => undefined);
  return useMemo(() => {
    if (/\.svg$/i.test(path)) {
      const text = localArtifactText(path);
      if (text !== undefined) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    }
    if (storedVersion && (!onlineManager.isOnline() || !version || storedVersion === version)) {
      const bytes = getBytes(entity(resolve(path)));
      if (bytes) return imageDataUri(path, bytes);
    }
    // The server's content URL returns the original, not a thumbnail.
    // Scrolling the library must not download every image in view.
    return hasStore() ? undefined : artifactContentUrl(path);
  }, [path, version, storedVersion]);
}
