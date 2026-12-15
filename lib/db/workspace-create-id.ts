import { createHash } from "node:crypto";

/** Stable, owner-scoped primary key for retried mobile creates. Requests
 * without a mutation ID continue to use the table's random ID default. */
export function workspaceCreateId(userId: string, scope: string, mutationId?: unknown) {
  if (mutationId === undefined) return undefined;
  if (typeof mutationId !== "string" || !/^[\w:-]{1,128}$/.test(mutationId)) {
    throw new Error("Invalid mutation ID.");
  }
  const hex = createHash("sha256").update(JSON.stringify([userId, scope, mutationId])).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
