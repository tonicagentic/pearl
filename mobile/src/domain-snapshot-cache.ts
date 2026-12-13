/**
 * Per-account disk snapshots for Projects/Goals/etc. lists so hubs paint after
 * relaunch without waiting on the first network round-trip.
 *
 * Stored in `Paths.cache/pearl-domain/<sha256>` (excluded from iCloud Backup
 * on iOS, and raw email addresses are never written as directory names).
 */

import { Directory, File } from "expo-file-system";
import { Platform } from "react-native";

import {
  parseDomainSnapshot,
  parseDomainValueSnapshot,
  serializeDomainSnapshot,
  serializeDomainValueSnapshot,
  type DomainSnapshot,
  type DomainSnapshotKind,
  type DomainValueSnapshot,
} from "../../lib/chat/domain-snapshot-codec";
import {
  accountStorageSlug,
  domainCacheRootDirectory,
  removeLegacyDocumentDomainDir,
} from "./local-data-wipe";

export {
  DOMAIN_SNAPSHOT_VERSION,
  buildDomainSnapshot,
  serializeDomainSnapshot,
  serializeDomainValueSnapshot,
  parseDomainSnapshot,
  parseDomainValueSnapshot,
  type DomainSnapshot,
  type DomainSnapshotKind,
  type DomainValueSnapshot,
} from "../../lib/chat/domain-snapshot-codec";

/** Prefer this staleTime for projects/goals list queries when disk-backed. */
export const DOMAIN_LIST_STALE_MS = 60_000;

async function accountDirectory(accountKey: string): Promise<Directory> {
  removeLegacyDocumentDomainDir();
  const root = domainCacheRootDirectory();
  const slug = await accountStorageSlug(accountKey);
  const dir = new Directory(root, slug);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

async function snapshotFile(
  accountKey: string,
  kind: DomainSnapshotKind,
): Promise<File> {
  return new File(await accountDirectory(accountKey), `${kind}.json`);
}

function diskEnabled(): boolean {
  return Platform.OS !== "web";
}

export async function readDomainSnapshot<T>(
  accountKey: string,
  kind: DomainSnapshotKind,
): Promise<DomainSnapshot<T> | null> {
  if (!diskEnabled() || !accountKey || accountKey === "signed-out") {
    return null;
  }
  try {
    const file = await snapshotFile(accountKey, kind);
    if (!file.exists) return null;
    const raw = await file.text();
    return parseDomainSnapshot<T>(raw);
  } catch {
    return null;
  }
}

export async function writeDomainSnapshot<T>(
  accountKey: string,
  kind: DomainSnapshotKind,
  items: readonly T[],
): Promise<void> {
  if (!diskEnabled() || !accountKey || accountKey === "signed-out") return;
  try {
    const file = await snapshotFile(accountKey, kind);
    const body = serializeDomainSnapshot(items);
    if (file.exists) {
      file.create({ overwrite: true });
    } else {
      file.create();
    }
    await file.write(body);
  } catch {
    // Best-effort cache; hubs still work from network.
  }
}

export async function readDomainValueSnapshot<T>(
  accountKey: string,
  kind: DomainSnapshotKind,
): Promise<DomainValueSnapshot<T> | null> {
  if (!diskEnabled() || !accountKey || accountKey === "signed-out") {
    return null;
  }
  try {
    const file = await snapshotFile(accountKey, kind);
    if (!file.exists) return null;
    const raw = await file.text();
    return parseDomainValueSnapshot<T>(raw);
  } catch {
    return null;
  }
}

export async function writeDomainValueSnapshot<T>(
  accountKey: string,
  kind: DomainSnapshotKind,
  data: T,
): Promise<void> {
  if (!diskEnabled() || !accountKey || accountKey === "signed-out") return;
  try {
    const file = await snapshotFile(accountKey, kind);
    const body = Array.isArray(data)
      ? serializeDomainSnapshot(data)
      : serializeDomainValueSnapshot(data);
    if (file.exists) {
      file.create({ overwrite: true });
    } else {
      file.create();
    }
    await file.write(body);
  } catch {
    // Best-effort cache; hubs still work from network.
  }
}

export async function clearDomainSnapshots(accountKey: string): Promise<void> {
  if (!diskEnabled() || !accountKey) return;
  try {
    const dir = await accountDirectory(accountKey);
    if (dir.exists) {
      dir.delete();
    }
  } catch {
    // Ignore cleanup failures.
  }
}
