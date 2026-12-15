import { createHash } from "node:crypto";
import { defaultNamespace } from "eve/memory";
import { vercelBlob } from "eve/memory/file/vercel";
import { changeFacts, MemoryConflict, type FactOp, type FactState } from "./facts.ts";
import {
  emptyMemoryFile, formatMemoryDocument, MemoryInputError, MEMORY_RECALL_CHARACTER_LIMIT,
  parseMemoryDocument, recallCharacterCount, type MemoryEntry, type MemoryNotice,
} from "./file-document.ts";
import { loadStore, writeStore } from "./store.ts";

export const PROFILE_NAMESPACE = "pearl-profile-v2";
const legacyNodes = [
  "__root__", "eve:memory-wrapper:tools/profile.ts:from:memory/profile.ts",
  "tools/profile.ts", "tools/profile", "memory/profile.ts", "memory/profile",
];

function prefix(bytes: Buffer) {
  const size = Buffer.allocUnsafe(4);
  size.writeUInt32BE(bytes.length);
  return Buffer.concat([size, bytes]);
}

// Mirrors eve's versioned scope encoding for authenticated non-agent callers.
export function memoryScopeKey(namespace: string, value: string) {
  const digest = (kind: string, bytes: Buffer) =>
    `${kind}_${createHash("sha256").update(bytes).digest("base64url")}`;
  const scalar = (kind: string, text: string) =>
    Buffer.concat([Buffer.from(`${kind}-v1\0`), prefix(Buffer.from(text))]);
  return digest("memscope1", Buffer.concat([
    Buffer.from("eve-memory-composite-v1\0"),
    prefix(Buffer.from(digest("memns1", scalar("namespace", namespace)))),
    prefix(Buffer.from(digest("memscope1", scalar("scope-scalar", value)))),
  ]));
}

export function memoryScopeValue(authMode: string, userId: string) {
  if (authMode === "local-dev") return "local-dev";
  if (authMode === "password") return JSON.stringify(["user", "password", "eve-chat-template", userId]);
  if (authMode === "vercel" || authMode === "email") return JSON.stringify(["user", "better-auth", "better-auth", userId]);
  return null;
}

function legacyKeys(authMode: string, userId: string) {
  const value = memoryScopeValue(authMode, userId);
  if (!value || authMode === "local-dev") return [];
  return legacyNodes.map(node => memoryScopeKey(defaultNamespace({
    appRoot: process.cwd(), node, slot: "profile",
  }), value));
}

function blobAuth() {
  const storeId = process.env.EVE_MEMORY_BLOB_STORE_ID?.trim();
  const token = process.env.EVE_MEMORY_BLOB_READ_WRITE_TOKEN?.trim();
  return storeId ? { storeId } : token ? { token } : null;
}

async function legacy(authMode: string, userId: string) {
  const auth = blobAuth();
  if (auth) {
    const backend = vercelBlob(auth);
    const signal = AbortSignal.timeout(10_000);
    for (const key of legacyKeys(authMode, userId)) {
      const doc = await backend.read({ key, signal });
      if (doc) return { file: parseMemoryDocument(doc.content), version: doc.version };
    }
  }
  return { file: emptyMemoryFile(), version: null };
}

export async function deleteLegacyMemory(userId: string) {
  const auth = blobAuth();
  if (!auth) return;
  const { del } = await import("@vercel/blob");
  const paths = ["email", "password"].flatMap(mode =>
    legacyKeys(mode, userId).map(key => `eve/memory/file/${encodeURIComponent(key)}/MEMORY.md`));
  await del(paths, auth);
}

export class MemoryUnavailableError extends Error {
  readonly reason: "no-storage" | "read-failed" | "conflict";
  constructor(reason: MemoryUnavailableError["reason"], message: string) {
    super(message);
    this.name = "MemoryUnavailableError";
    this.reason = reason;
  }
}

function partition(authMode: string, userId: string, lockedKey?: string) {
  const value = memoryScopeValue(authMode, userId);
  if (!value || !userId) throw new MemoryUnavailableError("no-storage", "Sign in to use memory.");
  const key = memoryScopeKey(PROFILE_NAMESPACE, value);
  if (lockedKey !== undefined && lockedKey !== key) throw new MemoryUnavailableError("no-storage", "Memory scope mismatch.");
  return { key, userId };
}

function unavailable(error: unknown): never {
  if (error instanceof MemoryConflict) throw new MemoryUnavailableError("conflict", "Memory changed. Refresh and try again.");
  if (error instanceof MemoryInputError || error instanceof MemoryUnavailableError) throw error;
  throw new MemoryUnavailableError("read-failed", "Encrypted memory is unavailable. Please try again later.");
}

// Match eve dev/eval's throwaway local principal without requiring real keys.
const local = new Map<string, FactState>();
function localState(key: string): FactState {
  return local.get(key) ?? { entries: [], lastAllocatedIndex: -1, historyEnabled: false, historySince: null, excludedChats: [] };
}

export async function loadProfileFacts(authMode: string, userId: string, lockedKey?: string): Promise<FactState> {
  try {
    const scope = partition(authMode, userId, lockedKey);
    if (authMode === "local-dev") return localState(scope.key);
    return await loadStore(scope, () => legacy(authMode, userId));
  } catch (error) { return unavailable(error); }
}

export async function readProfileMemory(authMode: string, userId: string) {
  try {
    const state = await loadProfileFacts(authMode, userId);
    if (!state.entries.length) return { state: "empty", reason: "no-document" } as const;
    return { state: "ok", content: formatMemoryDocument(state) } as const;
  } catch {
    return { state: "unavailable", reason: "read-failed" } as const;
  }
}

export function buildMemorySummary(entries: readonly MemoryEntry[], chars: number, limit: number) {
  const recallPercent = limit > 0 ? Math.min(100, Math.round(chars / limit * 100)) : 0;
  return {
    entryCount: entries.length, recallPercent,
    overview: `${entries.length} saved ${entries.length === 1 ? "fact" : "facts"}. Pinned facts use ${recallPercent}% of core context. Other facts are retrieved when relevant.`,
    highlights: entries.slice(-4).reverse().map(entry => entry.text.slice(0, 140)),
  };
}

function toSnapshot(file: FactState) {
  const pinned = file.entries.filter(e => e.pinned);
  const recallCharacters = pinned.length ? recallCharacterCount(pinned) : 0;
  return {
    entries: file.entries, version: file.version, historyEnabled: file.historyEnabled,
    recallCharacters, recallLimit: MEMORY_RECALL_CHARACTER_LIMIT,
    summary: buildMemorySummary(file.entries, recallCharacters, MEMORY_RECALL_CHARACTER_LIMIT),
  };
}

export type MemorySnapshot = ReturnType<typeof toSnapshot>;
export type MemorySummary = MemorySnapshot["summary"];
export type ProfileMemoryResult = Awaited<ReturnType<typeof readProfileMemory>>;
export type MemoryMutationSnapshot = MemorySnapshot & { notice: MemoryNotice | null; entry?: MemoryEntry };

export async function listProfileMemory(authMode: string, userId: string) {
  return toSnapshot(await loadProfileFacts(authMode, userId));
}

export async function mutateProfileMemory(
  authMode: string, userId: string, op: FactOp, lockedKey?: string,
): Promise<MemoryMutationSnapshot> {
  try {
    const scope = partition(authMode, userId, lockedKey);
    const change = authMode === "local-dev"
      ? changeFacts(localState(scope.key), op)
      : await writeStore(scope, () => legacy(authMode, userId), op);
    if (authMode === "local-dev") local.set(scope.key, change.state);
    return { ...toSnapshot(change.state), notice: change.notice ?? null, entry: change.entry };
  } catch (error) { return unavailable(error); }
}
