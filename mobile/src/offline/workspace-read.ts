import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { queuedActions } from "./actions";
import { getLocal } from "./store";

export type QuerySource = { client?: QueryClient; signal?: AbortSignal };

/** Includes tombstones: a row missing locally while its delete is queued
 * must not be reintroduced by a refresh, even if the refresh began earlier. */
export function mergePending<T extends { readonly id: string }>(
  family: string, rows: readonly T[], local: readonly T[] | undefined,
): T[] {
  const pending = new Set<string>();
  const removedProjects = new Set<string>();
  const removedGoals = new Set<string>();
  for (const { op } of queuedActions()) {
    if (op.kind === "project:delete") removedProjects.add(op.id);
    if (op.kind === "goal:delete") removedGoals.add(op.id);
    if (op.kind === "registered") {
      if (op.entity.startsWith(`${family}:`)) pending.add(op.entity.slice(family.length + 1));
    } else if (op.kind.startsWith(`${family}:`)) {
      if ("id" in op) pending.add(op.id);
      if ("tempId" in op) pending.add(op.tempId);
    }
  }
  const remote = rows.filter((row) => !pending.has(row.id));
  // Parent deletions unfile otherwise untouched children on the server.
  // Until replay finishes, stale reads still contain the obsolete foreign key.
  if (removedProjects.size || removedGoals.size) {
    for (let i = 0; i < remote.length; i++) {
      const row = remote[i]!;
      if ("projectId" in row && typeof row.projectId === "string" && removedProjects.has(row.projectId)) {
        remote[i] = { ...row, projectId: null, projectName: null };
      }
      if ("goalId" in row && typeof row.goalId === "string" && removedGoals.has(row.goalId)) {
        remote[i] = { ...remote[i]!, goalId: null };
      }
    }
  }
  if (!pending.size) return remote;
  return [
    ...(local ?? []).filter((row) => pending.has(row.id)),
    ...remote,
  ];
}

export function cached<T>(source: QuerySource | undefined, key: QueryKey) {
  return source?.client?.getQueryData<T>(key) ??
    getLocal<{ data: T }>(`query:${JSON.stringify(key)}`)?.data;
}

export async function guardedRead<T>(
  client: QueryClient, key: QueryKey, pending: () => boolean, fetch: () => Promise<T>,
): Promise<T> {
  const prior = client.getQueryData<T>(key);
  if (prior !== undefined && pending()) return prior;
  const next = await fetch();
  const current = client.getQueryData<T>(key);
  if (current !== undefined && (current !== prior || pending())) return current;
  return next;
}
