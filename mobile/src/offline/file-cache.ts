import { queuedActions } from "./actions";
import { getBytes, getLocal, listLocal, putBytes, putLocal, removeBytes, removeLocal, transaction } from "./store";

export const FILE_UNAVAILABLE = "This file isn’t available offline. Connect to download it, then choose Keep offline.";
const META = "file-cache:";
const MAX_FILES = 250;
const MAX_BYTES = 100 * 1024 * 1024;

type CacheRecord = {
  size: number;
  accessed: number;
  pinned: boolean;
  version?: string;
};

export function fileInfo(entity: string) {
  return getLocal<CacheRecord>(META + entity);
}

export function readCachedBytes(entity: string) {
  const info = fileInfo(entity);
  if (!info) return;
  const bytes = getBytes(entity);
  if (bytes && Date.now() - info.accessed > 60_000) {
    putLocal(META + entity, { ...info, accessed: Date.now() });
  }
  return bytes;
}

export function forgetBytes(entity: string) {
  transaction(() => {
    removeBytes(entity);
    removeLocal(META + entity);
  });
}

export function pinCachedFile(entity: string, pinned: boolean) {
  const info = fileInfo(entity);
  if (!info) throw new Error(FILE_UNAVAILABLE);
  putLocal(META + entity, { ...info, pinned });
}

/** Only reproducible, unpinned copies count against the disposable cache budget. */
export function cacheBytes(entity: string, data: Uint8Array, version?: string, pinned?: boolean) {
  transaction(() => {
    const info: CacheRecord = {
      accessed: Date.now(), size: data.byteLength, version,
      pinned: pinned ?? fileInfo(entity)?.pinned ?? false,
    };
    putBytes(entity, data);
    putLocal(META + entity, info);
    const pending = new Set(queuedActions().flatMap(({ op }) =>
      op.kind === "registered" ? [op.entity] : []));
    const disposable = listLocal<CacheRecord>(META)
      .filter(({ key, value }) => !value.pinned && !pending.has(key.slice(META.length)))
      .sort((a, b) => a.value.accessed - b.value.accessed);
    let size = disposable.reduce((sum, { value }) => sum + value.size, 0);
    let count = disposable.length;
    for (const row of disposable) {
      if (count <= MAX_FILES && size <= MAX_BYTES) break;
      if (row.key === META + entity) continue;
      forgetBytes(row.key.slice(META.length));
      count--;
      size -= row.value.size;
    }
  });
}
