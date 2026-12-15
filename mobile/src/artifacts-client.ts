import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform, Share } from "react-native";
import { useMemo, useSyncExternalStore } from "react";

import { artifactKindFromBasename, type ArtifactKind } from "../../lib/library/artifact-kind";
import { MAX_ARTIFACT_BYTES, validArtifactName } from "../../lib/library/artifact-upload";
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

export function artifactAuthHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return credential ? { authorization: `Bearer ${credential}` } : {};
}

export function artifactContentUrl(pathname: string, options?: { readonly download?: boolean }) {
  const params = new URLSearchParams({ pathname });
  if (options?.download) params.set("download", "1");
  return `${AGENT_URL}/api/artifacts/content?${params}`;
}

// The canvas defaults unknown extensions to text. Never eagerly download or
// edit a binary (e.g. an Office document) just because it has no previewer.
export function isTextArtifact(name: string) {
  return /\.(mdx?|markdown|txt|csv|tsv|jsonl?|ya?ml|xml|svg|html?|css|[cm]?[jt]sx?|py|sh|sql|toml|mmd|log|rst|tex|go|java|c|cpp|h|rb|rs|php|swift|kt|ini|conf|env)$/i.test(name)
    || !name.split("/").pop()?.includes(".");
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

export async function fetchArtifactText(path: string, signal?: AbortSignal): Promise<string> {
  const store = currentStore();
  const pathname = resolve(path);
  const version = getLocal<ArtifactDto>(rowKey(pathname))?.uploadedAt;
  const cached = getLocal<TextCopy>(bodyKey(pathname));
  if (cached && (!onlineManager.isOnline() || cached.version === version || hasPendingAction(entity(pathname)))) {
    return cached.content;
  }
  let content: string;
  try {
    content = await (await download(pathname, signal)).text();
  } catch (error) {
    if (cached && error instanceof Error && error.message === FILE_UNAVAILABLE && store === currentStore()) return cached.content;
    throw error;
  }
  if (signal?.aborted || store !== currentStore()) throw new Error("Download cancelled.");
  if (store) {
    if (hasPendingAction(entity(pathname)) || getLocal<ArtifactDto>(rowKey(pathname))?.uploadedAt !== version) {
      const newer = localArtifactText(pathname);
      if (newer === undefined) throw new Error("File changed. Try again.");
      return newer;
    }
    cacheArtifactText(pathname, content, version);
  }
  return content;
}

async function putText(input: { pathname: string; content: string }) {
  await authedVoid("/api/artifacts/content", { method: "PUT", json: input });
}
registerAction("artifact.save", putText);

export async function saveArtifactText(path: string, content: string) {
  const pathname = resolve(path);
  if (content.length > 202_000) throw new Error("Content must be 202,000 characters or fewer.");
  if (!hasStore()) return putText({ pathname, content });
  transaction(() => {
    enqueueAction("artifact.save", entity(pathname), { pathname, content });
    const row = getLocal<ArtifactDto>(rowKey(pathname));
    const version = new Date().toISOString();
    cacheArtifactText(pathname, content, version);
    if (row) putLocal(rowKey(pathname), { ...row, uploadedAt: version, size: new TextEncoder().encode(content).length });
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
  const version = getLocal<ArtifactDto>(rowKey(pathname))?.uploadedAt;
  const id = entity(pathname);
  if (isTextArtifact(pathname)) return new TextEncoder().encode(await fetchArtifactText(pathname, signal));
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
async function postUpload({ id, name }: Upload, bytes: Uint8Array) {
  return authedJson<{ pathname: string }>(`/api/artifacts?${new URLSearchParams({ id, name })}`, {
    method: "POST", body: bytes.slice().buffer,
    headers: { "content-type": "application/octet-stream" },
  });
}

registerAction<Upload>("artifact.upload", async (input, _, client) => {
  const store = currentStore();
  const tempId = input.pathname;
  const uploaded = resolve(tempId);
  if (uploaded !== tempId) return { tempId, serverId: uploaded };
  const bytes = readCachedBytes(entity(tempId));
  if (!bytes) throw new Error("Missing upload data.");
  const { pathname: serverId } = await postUpload(input, bytes);
  if (currentStore() !== store) return;
  transaction(() => {
    const row = getLocal<ArtifactDto>(rowKey(tempId));
    const content = localArtifactText(tempId);
    const pinned = fileInfo(entity(tempId))?.pinned;
    forgetArtifact(tempId);
    putLocal(`alias:${tempId}`, serverId);
    if (row) {
      putLocal(rowKey(serverId), { ...row, pathname: serverId }, row.basename);
      if (content !== undefined) cacheArtifactText(serverId, content, row.uploadedAt);
      else cacheBytes(entity(serverId), bytes, row.uploadedAt, pinned);
    }
  });
  client.setQueryData(["library"], localLibrary());
  return { tempId, serverId };
});

export async function uploadArtifact(name: string, bytes: Uint8Array, client: QueryClient) {
  if (!validArtifactName(name)) throw new Error("Choose an image, PDF, text, Markdown, CSV or JSON file with a valid name.");
  if (!bytes.length || bytes.length > MAX_ARTIFACT_BYTES) throw new Error("Choose a nonempty file up to 3 MB.");
  const id = randomUUID();
  const pathname = `temp:${id}/${name}`;
  const upload = { id, name, pathname };
  if (!hasStore()) {
    await postUpload(upload, bytes);
    await client.invalidateQueries({ queryKey: ["library"] });
    return;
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

export async function shareArtifact(item: Pick<ArtifactDto, "pathname" | "basename">) {
  const file = await downloadArtifactToCache(item);
  try {
    if (Platform.OS === "ios") await Share.share({ url: file.uri, title: item.basename });
    else if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { dialogTitle: item.basename });
    else throw new Error("Sharing is unavailable on this device.");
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
