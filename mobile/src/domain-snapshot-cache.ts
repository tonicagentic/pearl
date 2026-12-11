/**
 * Per-account disk snapshots for Projects/Goals lists so hubs paint after
 * relaunch without waiting on the first network round-trip.
 */

import { Directory, File, Paths } from "expo-file-system";
import { Platform } from "react-native";

import {
  DOMAIN_SNAPSHOT_VERSION,
  parseDomainSnapshot,
  parseDomainValueSnapshot,
  serializeDomainSnapshot,
  serializeDomainValueSnapshot,
  type DomainSnapshot,
  type DomainSnapshotKind,
  type DomainValueSnapshot,
} from "../../lib/chat/domain-snapshot-codec";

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

function sanitizeAccountKey(accountKey: string): string {
  const cleaned = accountKey
    .replace(/[^a-zA-Z0-9._:@-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (cleaned || "account").slice(0, 180);
}

function accountDirectory(accountKey: string): Directory {
  const root = new Directory(Paths.document, "pearl-domain");
  if (!root.exists) {
    root.create({ intermediates: true, idempotent: true });
  }
  const dir = new Directory(root, sanitizeAccountKey(accountKey));
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function snapshotFile(accountKey: string, kind: DomainSnapshotKind): File {
  return new File(accountDirectory(accountKey), `${kind}.json`);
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
    const file = snapshotFile(accountKey, kind);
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
    const file = snapshotFile(accountKey, kind);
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
    const file = snapshotFile(accountKey, kind);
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
    const file = snapshotFile(accountKey, kind);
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
    const dir = accountDirectory(accountKey);
    if (dir.exists) {
      dir.delete();
    }
  } catch {
    // Ignore cleanup failures.
  }
}
