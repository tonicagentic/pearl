import type { SQLiteDatabase } from "expo-sqlite";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Directory, File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { accountStorageSlug } from "../local-data-wipe";
import { parseDomainValueSnapshot } from "../../../lib/chat/domain-snapshot-codec";

type Workspace = { scope: string; db: SQLiteDatabase };
let active: Workspace | undefined;
const listeners = new Set<() => void>();
let notifying = false;

export function subscribeLocal(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Allocated bytes for the encrypted on-device SQLite database. */
export function localStorageBytes(): number | null {
  const db = active?.db;
  if (!db) return null;
  const pageCount =
    db.getFirstSync<{ page_count: number }>("PRAGMA page_count")?.page_count;
  const pageSize =
    db.getFirstSync<{ page_size: number }>("PRAGMA page_size")?.page_size;
  return typeof pageCount === "number" && typeof pageSize === "number"
    ? pageCount * pageSize
    : null;
}

function notify() {
  if (notifying) return;
  notifying = true;
  queueMicrotask(() => {
    notifying = false;
    for (const listener of listeners) listener();
  });
}

export function hasStore() {
  return !!active;
}
export function currentStore() {
  return active;
}

function database() {
  if (!active)
    throw new Error(
      "Offline storage is locked. Your changes haven't been saved.",
    );
  return active.db;
}

/** All nested writes use the same keyed connection, including the outbox. */
export function transaction<T>(fn: () => T): T {
  const db = database();
  if (db.isInTransactionSync()) return fn();
  let value!: T;
  db.withTransactionSync(() => {
    value = fn();
    if (value instanceof Promise)
      throw new Error("Offline writes must be synchronous.");
  });
  return value;
}

export function getLocal<T>(key: string): T | undefined {
  const row = active?.db.getFirstSync<{ value: string }>(
    "SELECT value FROM records WHERE key=?",
    key,
  );
  return row ? (JSON.parse(row.value) as T) : undefined;
}

export function listLocal<T>(prefix: string): { key: string; value: T }[] {
  const rows = active?.db.getAllSync<{ key: string; value: string }>(
    "SELECT key, value FROM records WHERE key>=? AND key<? ORDER BY rowid",
    prefix,
    prefix + "\u{10ffff}",
  );
  return (
    rows?.map(({ key, value }) => ({ key, value: JSON.parse(value) as T })) ??
    []
  );
}

export function putLocal(key: string, value: unknown, searchText?: string) {
  transaction(() => {
    const db = database();
    const row = db.getFirstSync<{ rowid: number }>(
      "INSERT INTO records(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value RETURNING id AS rowid",
      key,
      JSON.stringify(value),
    )!;
    if (searchText !== undefined) {
      db.runSync(
        "INSERT OR REPLACE INTO search(rowid,body) VALUES(?,?)",
        row.rowid,
        searchText,
      );
    }
  });
  notify();
}

export function removeLocal(key: string) {
  database().runSync("DELETE FROM records WHERE key=?", key);
  notify();
}

export function searchLocal(
  prefix: string,
  text: string,
  limit = 50,
): string[] {
  const words = text.match(/[\p{L}\p{N}\p{M}]+/gu);
  if (!words || !active) return [];
  return active.db
    .getAllSync<{ key: string }>(
      `SELECT key FROM search JOIN records ON records.rowid=search.rowid
     WHERE search MATCH ? AND key>=? AND key<? ORDER BY rank LIMIT ?`,
      words.map((word) => `"${word}"*`).join(" AND "),
      prefix,
      prefix + "\u{10ffff}",
      limit,
    )
    .map((row) => row.key);
}

export function putBytes(key: string, data: Uint8Array) {
  database().runSync(
    "INSERT OR REPLACE INTO files(key,data) VALUES(?,?)",
    key,
    data,
  );
  notify();
}
export function getBytes(key: string) {
  return active?.db.getFirstSync<{ data: Uint8Array }>(
    "SELECT data FROM files WHERE key=?",
    key,
  )?.data;
}
export function removeBytes(key: string) {
  database().runSync("DELETE FROM files WHERE key=?", key);
  notify();
}

export function initializeDatabase(db: SQLiteDatabase, key: string) {
  // Stock SQLite silently ignores PRAGMA key. Do not create even an empty schema there.
  if (
    !db.getFirstSync<{ cipher_version: string }>("PRAGMA cipher_version")
      ?.cipher_version ||
    !/^[a-f0-9]{64}$/.test(key)
  )
    throw new Error("Encrypted storage unavailable.");
  db.execSync(`PRAGMA key = "x'${key}'";`);
  db.execSync(`
    PRAGMA temp_store=MEMORY;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS files(key TEXT PRIMARY KEY, data BLOB NOT NULL);
    CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(body);
    CREATE TRIGGER IF NOT EXISTS clear_search AFTER DELETE ON records
      BEGIN DELETE FROM search WHERE rowid=old.id; END;
  `);
}

function migrateLegacy(slug: string) {
  const dirs = [Paths.document, Paths.cache].map(
    (root) => new Directory(root, "pearl-domain", slug),
  );
  for (const dir of dirs) {
    if (!dir.exists) continue;
    const outbox = new File(dir, "outbox.json");
    const pending: unknown = outbox.exists ? JSON.parse(outbox.textSync()) : [];
    if (
      !Array.isArray(pending) ||
      pending.some((entry) => !entry?.queueId || !entry.op?.kind)
    ) {
      throw new Error("Can't import pending changes.");
    }
    transaction(() => {
      const marker = `imported:${dir.name}:${dir.uri.includes("/Documents/") ? "documents" : "cache"}`;
      if (getLocal(marker)) return;
      const old = getLocal<{ queueId: string }[]>("outbox") ?? [];
      const ids = new Set(old.map((entry) => entry.queueId));
      putLocal("outbox", [
        ...old,
        ...pending.filter((entry) => !ids.has(entry.queueId)),
      ]);
      for (const kind of [
        "projects",
        "goals",
        "tasks",
        "notes",
        "wiki",
        "library",
        "feed",
        "automations",
      ]) {
        const file = new File(dir, `${kind}.json`);
        if (!file.exists) continue;
        const snap = parseDomainValueSnapshot(file.textSync());
        const key = `query:${JSON.stringify([kind])}`;
        if (snap && !getLocal(key))
          putLocal(key, {
            data: snap.data,
            updatedAt: Date.parse(snap.fetchedAt),
          });
      }
      putLocal(marker, true);
    });
    dir.delete();
  }
}

export function lockStore() {
  const prior = active;
  active = undefined;
  try {
    prior?.db.closeSync();
  } catch {
    // A native close error must not prevent clearing the session or its key.
  }
  notify();
}

const directory = () => new Directory(Paths.document, "pearl-private").uri;
const keyName = (scope: string) => `pearl.offline.${scope}`;

export async function openStore(
  scope: string,
  legacyEmail: string | null,
  cancelled: () => boolean,
) {
  if (Platform.OS === "web") return;
  // Load lazily so the signed-out app and the web bundle need no SQLite runtime.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SQLite: typeof import("expo-sqlite") = require("expo-sqlite");
  const slug = legacyEmail
    ? await accountStorageSlug(`account:${legacyEmail}`)
    : null;
  let key = await SecureStore.getItemAsync(keyName(scope));
  if (cancelled()) return;
  if (!key) {
    if (new File(directory(), `${scope}.sqlite`).exists)
      throw new Error("Missing workspace key.");
    key = Array.from(Crypto.getRandomBytes(32), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    await SecureStore.setItemAsync(keyName(scope), key, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  }
  if (cancelled()) return;
  lockStore();
  const db = SQLite.openDatabaseSync(
    `${scope}.sqlite`,
    { useNewConnection: true },
    directory(),
  );
  try {
    initializeDatabase(db, key);
    active = { scope, db };
    if (slug) migrateLegacy(slug);
  } catch (error) {
    active = undefined;
    db.closeSync();
    throw error;
  }
}

export function eraseStore(scope: string) {
  if (active?.scope === scope) lockStore();
  if (Platform.OS === "web") return;
  SecureStore.deleteItemAsync(keyName(scope)).catch(() => {});
  for (const suffix of ["", "-shm", "-wal", "-journal"]) {
    try {
      const file = new File(directory(), `${scope}.sqlite${suffix}`);
      if (file.exists) file.delete();
    } catch {
      // Continue cleaning up the remaining encrypted files and signing out.
      // The device-only key is removed independently above.
    }
  }
}
