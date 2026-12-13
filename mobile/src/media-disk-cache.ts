import { Directory, File, Paths } from "expo-file-system";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

/**
 * Local disk cache for remote media (generated images, attachment HTTPS
 * URLs). Keys are scoped per active account (hashed) and by Blob pathname
 * so signed query tokens that rotate do not bust the cache, and evicted
 * once file count or total disk usage exceeds the cap.
 */

const MAX_CACHE_FILES = 250;
const MAX_CACHE_BYTES = 100 * 1024 * 1024; // 100 MB

const memory = new Map<string, string>();
let activeAccountPrefix = "anon";

function shortAccountHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

/** Scope media disk cache entries to the currently signed-in account. */
export function setMediaCacheAccountScope(accountKey: string | null): void {
  const normalized = accountKey?.trim().toLowerCase() ?? "";
  const next = normalized ? `u_${shortAccountHash(normalized)}` : "anon";
  if (next !== activeAccountPrefix) {
    activeAccountPrefix = next;
    memory.clear();
  }
}

function cacheDirectory(): Directory {
  const dir = new Directory(Paths.cache, "pearl-media");
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function scopedKey(key: string): string {
  return `${activeAccountPrefix}__${key}`;
}

function sanitizeKey(key: string): string {
  const cleaned = scopedKey(key)
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (cleaned || "media").slice(0, 180);
}

/** Wipe in-memory index and all cached remote media files on disk. */
export function clearMediaDiskCache(): void {
  memory.clear();
  if (Platform.OS === "web") return;
  try {
    const dir = new Directory(Paths.cache, "pearl-media");
    if (dir.exists) {
      dir.delete();
    }
  } catch {
    // Best-effort cleanup.
  }
}

function evictMediaCacheIfNeeded(): void {
  if (Platform.OS === "web") return;
  try {
    const dir = new Directory(Paths.cache, "pearl-media");
    if (!dir.exists) return;
    const files = dir.list().filter((entry): entry is File => entry instanceof File);
    if (files.length <= MAX_CACHE_FILES) {
      let totalBytes = 0;
      for (const file of files) {
        totalBytes += file.size ?? 0;
      }
      if (totalBytes <= MAX_CACHE_BYTES) return;
    }

    const withStats = files.map((file) => ({
      file,
      size: file.size ?? 0,
      mtime: file.modificationTime ?? 0,
    }));
    // Oldest modified files first.
    withStats.sort((a, b) => a.mtime - b.mtime);

    let remainingCount = withStats.length;
    let remainingBytes = withStats.reduce((sum, entry) => sum + entry.size, 0);
    for (const entry of withStats) {
      if (remainingCount <= MAX_CACHE_FILES && remainingBytes <= MAX_CACHE_BYTES) {
        break;
      }
      try {
        entry.file.delete();
        remainingCount -= 1;
        remainingBytes -= entry.size;
      } catch {
        // ignore individual delete errors
      }
    }
  } catch {
    // Best-effort eviction.
  }
}

/** Stable cache key for a remote media URL (drops signed query params). */
export function mediaCacheKeyFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname || url;
  } catch {
    return url;
  }
}

function shouldCacheUrl(url: string): boolean {
  if (Platform.OS === "web") return false;
  if (!url) return false;
  if (/^(data:|file:|content:|ph:|assets-library:)/i.test(url)) return false;
  return /^https?:\/\//i.test(url);
}

/** Sync peek — memory or existing disk file, no network. */
export function peekCachedMediaUri(key: string): string | undefined {
  const normalized = key.trim();
  if (!normalized) return undefined;
  const hit = memory.get(normalized);
  if (hit) return hit;
  if (Platform.OS === "web") return undefined;
  try {
    const file = new File(cacheDirectory(), sanitizeKey(normalized));
    if (file.exists) {
      memory.set(normalized, file.uri);
      return file.uri;
    }
  } catch {
    // Ignore cache probe failures.
  }
  return undefined;
}

/**
 * Write bytes we already hold (upload response) into the disk cache so the
 * first Image mount paints `file://` instead of waiting on a remote GET.
 * No-op for data URLs / web / empty input. Failures leave the remote path.
 */
export async function seedMediaCache(args: {
  readonly url: string;
  readonly bytes: Uint8Array;
  readonly key?: string;
}): Promise<string | undefined> {
  if (!shouldCacheUrl(args.url) || args.bytes.byteLength === 0) {
    return undefined;
  }
  const key = (args.key?.trim() || mediaCacheKeyFromUrl(args.url)).trim();
  if (!key) return undefined;

  const existing = peekCachedMediaUri(key);
  if (existing) return existing;

  try {
    const dest = new File(cacheDirectory(), sanitizeKey(key));
    if (dest.exists) {
      memory.set(key, dest.uri);
      return dest.uri;
    }
    dest.create({ overwrite: true });
    dest.writeSync(args.bytes);
    memory.set(key, dest.uri);
    evictMediaCacheIfNeeded();
    return dest.uri;
  } catch {
    return undefined;
  }
}

/**
 * Ensure `url` is on disk under `key`. Returns a file:// URI when cached,
 * otherwise the original remote URL (download failure / web).
 */
export async function ensureMediaCached(args: {
  readonly key: string;
  readonly url: string;
}): Promise<string> {
  const key = args.key.trim() || mediaCacheKeyFromUrl(args.url);
  if (!shouldCacheUrl(args.url)) {
    return args.url;
  }

  const existing = peekCachedMediaUri(key);
  if (existing) return existing;

  try {
    const dest = new File(cacheDirectory(), sanitizeKey(key));
    if (dest.exists) {
      memory.set(key, dest.uri);
      return dest.uri;
    }
    const file = await File.downloadFileAsync(args.url, dest, {
      idempotent: true,
    });
    memory.set(key, file.uri);
    evictMediaCacheIfNeeded();
    return file.uri;
  } catch {
    return args.url;
  }
}

/**
 * Prefer a disk/memory hit for display; otherwise show the remote URL and
 * warm the cache for the next mount (no mid-display swap).
 */
export function useDisplayMediaUri(src: string, cacheKey?: string): string {
  const key = (cacheKey?.trim() || mediaCacheKeyFromUrl(src)).trim();
  const [displaySrc, setDisplaySrc] = useState(
    () => peekCachedMediaUri(key) || src,
  );

  useEffect(() => {
    const nextKey = (cacheKey?.trim() || mediaCacheKeyFromUrl(src)).trim();
    const hit = peekCachedMediaUri(nextKey);
    if (hit) {
      setDisplaySrc(hit);
      return;
    }
    setDisplaySrc(src);
    void ensureMediaCached({ key: nextKey, url: src });
  }, [src, cacheKey]);

  return displaySrc;
}
