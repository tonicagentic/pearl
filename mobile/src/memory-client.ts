// Long-term memory client for the mobile app: the signed-in principal's
// indexed facts, over /api/memory.

import { authedJson } from "./http";

import type { MemoryEntry } from "../../lib/memory/file-document";
export type { MemoryEntry };

export type MemorySummary = {
  entryCount: number;
  recallPercent: number;
  overview: string;
  highlights: string[];
};

export type MemorySnapshot = {
  entries: MemoryEntry[];
  version?: number;
  entry?: MemoryEntry;
  historyEnabled?: boolean;
  // Pinned text only. Searchable memories do not consume this budget.
  recallCharacters: number;
  recallLimit: number;
  summary?: MemorySummary;
  notice?: "duplicate" | "missing" | null;
};

export function fetchMemories(): Promise<MemorySnapshot> {
  return authedJson("/api/memory", { cache: "no-store" });
}

function postOp(json: Record<string, unknown>): Promise<MemorySnapshot> {
  return authedJson("/api/memory", { method: "POST", json });
}

export function addMemory(text: string, pinned?: boolean): Promise<MemorySnapshot> {
  return postOp({ op: "add", text, pinned });
}

export function updateMemory(
  index: number,
  text: string,
  expectedRevision?: number,
): Promise<MemorySnapshot> {
  return postOp({ op: "update", index, text, expectedRevision });
}

export function removeMemory(index: number, expectedRevision?: number): Promise<MemorySnapshot> {
  return postOp({ op: "remove", index, expectedRevision });
}

export function pinMemory(
  index: number,
  pinned: boolean,
  expectedRevision?: number,
): Promise<MemorySnapshot> {
  return postOp({ op: "pin", index, pinned, expectedRevision });
}

export function setHistoryEnabled(enabled: boolean): Promise<MemorySnapshot> {
  return postOp({ op: "history", enabled });
}

export function clearMemories(expectedVersion?: number): Promise<MemorySnapshot> {
  return postOp({ op: "clear", expectedVersion });
}
