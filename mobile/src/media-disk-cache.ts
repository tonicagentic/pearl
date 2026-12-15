import { onlineManager } from "@tanstack/react-query";
import { Directory, Paths } from "expo-file-system";
import { useMemo } from "react";
import { Platform } from "react-native";
import { mimeTypeForPath } from "../../lib/design/file-preview";
import { bytesToBase64 } from "./live-media";
import { cacheBytes, FILE_UNAVAILABLE, readCachedBytes } from "./offline/file-cache";
import { currentStore, getBytes, hasStore } from "./offline/store";

// The open encrypted store now controls account scope. Never recreate the
// legacy plaintext directory or use downloads from a previous account.
export function setMediaCacheAccountScope(_account: string | null) {
  clearMediaDiskCache();
}

export function clearMediaDiskCache() {
  if (Platform.OS === "web") return;
  try {
    const dir = new Directory(Paths.cache, "pearl-media");
    if (dir.exists) dir.delete();
  } catch {
    // Best-effort removal of pre-encryption media.
  }
}

export function mediaCacheKeyFromUrl(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith(".blob.vercel-storage.com")) {
      return parsed.origin + parsed.pathname;
    }
  } catch {
    // Relative and local URIs are never fetched.
  }
  return url;
}

export function imageDataUri(key: string, bytes: Uint8Array) {
  const mime = mimeTypeForPath(key.split("?")[0] ?? key);
  const native = bytes as Uint8Array & { toBase64?: () => string };
  return `data:${mime.startsWith("image/") ? mime : "image/jpeg"};base64,${native.toBase64?.() ?? bytesToBase64(bytes)}`;
}

export async function seedMediaCache(args: {
  readonly url: string;
  readonly bytes: Uint8Array;
  readonly key?: string;
}) {
  if (!hasStore() || !args.bytes.byteLength || !/^https?:/i.test(args.url)) return;
  cacheBytes(`media:${args.key || mediaCacheKeyFromUrl(args.url)}`, args.bytes);
}

export async function mediaBytes(url: string, key = mediaCacheKeyFromUrl(url)) {
  const store = currentStore();
  const entity = `media:${key}`;
  const hit = readCachedBytes(entity);
  if (hit) return hit;
  if (!onlineManager.isOnline()) throw new Error(FILE_UNAVAILABLE);
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not download this file.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (currentStore() !== store) throw new Error("Account changed.");
  if (store) cacheBytes(entity, bytes);
  return bytes;
}

/** Render cached bytes in memory. Plaintext files only exist during native preview/share. */
export function useDisplayMediaUri(src: string, cacheKey?: string) {
  return useMemo(() => {
    if (!/^https?:/i.test(src)) return src;
    const key = cacheKey?.trim() || mediaCacheKeyFromUrl(src);
    const bytes = getBytes(`media:${key}`);
    return bytes ? imageDataUri(key, bytes) : src;
  }, [src, cacheKey]);
}
