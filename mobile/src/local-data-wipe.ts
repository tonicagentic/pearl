import { Directory, File, Paths } from "expo-file-system";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";

const DOMAIN_DIR_NAME = "pearl-domain";
const TEMP_FILE_PATTERNS = [
  /^pearl-export-.*\.zip$/i,
  /^pearl-wiki-.*\.zip$/i,
  /^pearl-share-/i,
  /^pearl-preview-/i,
  /^pearl-live-.*\.wav$/i,
];

const accountSlugCache = new Map<string, string>();
let legacyDocumentMigrated = false;

/**
 * Deterministic SHA-256 directory slug so raw email addresses never appear
 * on the device filesystem.
 */
export async function accountStorageSlug(accountKey: string): Promise<string> {
  const normalized = accountKey.trim().toLowerCase();
  if (!normalized || normalized === "signed-out") return "signed-out";
  const cached = accountSlugCache.get(normalized);
  if (cached) return cached;

  try {
    if (typeof Crypto.digestStringAsync === "function") {
      const hex = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        normalized,
      );
      if (typeof hex === "string" && /^[0-9a-f]{16,}$/i.test(hex)) {
        const slug = `acct_${hex.slice(0, 32).toLowerCase()}`;
        accountSlugCache.set(normalized, slug);
        return slug;
      }
    }
  } catch {
    // Fall back to deterministic FNV-1a hash in environments without native Crypto.
  }

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i += 1) {
    const c = normalized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const slug = `acct_${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
  accountSlugCache.set(normalized, slug);
  return slug;
}

/**
 * Cache-backed root directory for domain snapshots and offline outboxes.
 * Lives in `Paths.cache` so iOS never uploads plaintext snapshots to iCloud Backup.
 */
export function domainCacheRootDirectory(): Directory {
  const root = new Directory(Paths.cache, DOMAIN_DIR_NAME);
  if (!root.exists) {
    root.create({ intermediates: true, idempotent: true });
  }
  return root;
}

/**
 * One-time migration cleanup: delete legacy plaintext `Documents/pearl-domain`
 * so iOS iCloud Backup no longer holds old snapshots or outboxes.
 */
export function removeLegacyDocumentDomainDir(): void {
  if (Platform.OS === "web" || legacyDocumentMigrated) return;
  legacyDocumentMigrated = true;
  try {
    const legacy = new Directory(Paths.document, DOMAIN_DIR_NAME);
    if (legacy.exists) {
      legacy.delete();
    }
  } catch {
    // Best-effort cleanup.
  }
}

/** Delete a temporary cache file safely (never throws). */
export function deleteTempFileSafe(fileOrUri: File | string | null | undefined): void {
  if (Platform.OS === "web" || !fileOrUri) return;
  try {
    const file = typeof fileOrUri === "string" ? new File(fileOrUri) : fileOrUri;
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort cleanup.
  }
}

/** Remove orphaned temporary exports, share files, previews, and live WAV buffers. */
export function sweepTempCacheFiles(): void {
  if (Platform.OS === "web") return;
  try {
    const cacheDir = new Directory(Paths.cache);
    if (!cacheDir.exists) return;
    const entries = cacheDir.list();
    for (const entry of entries) {
      if (entry instanceof File) {
        const name = entry.name;
        if (TEMP_FILE_PATTERNS.some((pattern) => pattern.test(name))) {
          try {
            entry.delete();
          } catch {
            // ignore individual file delete failures
          }
        }
      }
    }
  } catch {
    // Best-effort sweep.
  }
}

async function clearExpoImageCaches(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ExpoImage = require("expo-image") as {
      Image?: {
        clearDiskCache?: () => Promise<boolean>;
        clearMemoryCache?: () => Promise<boolean>;
      };
    };
    await Promise.allSettled([
      ExpoImage.Image?.clearMemoryCache?.(),
      ExpoImage.Image?.clearDiskCache?.(),
    ]);
  } catch {
    // Ignore when expo-image native module is absent (Jest / Expo Go).
  }
}

/**
 * Full on-device data wipe called on sign-out and account deletion so no
 * cached snapshots, offline queues, media attachments, or exports survive.
 */
export async function wipeLocalAccountData(
  clearMediaCache?: () => void,
): Promise<void> {
  if (Platform.OS === "web") return;

  try {
    const legacy = new Directory(Paths.document, DOMAIN_DIR_NAME);
    if (legacy.exists) {
      legacy.delete();
    }
  } catch {
    // ignore
  }

  try {
    const domainCache = new Directory(Paths.cache, DOMAIN_DIR_NAME);
    if (domainCache.exists) {
      domainCache.delete();
    }
  } catch {
    // ignore
  }

  try {
    clearMediaCache?.();
  } catch {
    // ignore
  }

  sweepTempCacheFiles();
  await clearExpoImageCaches();
}
