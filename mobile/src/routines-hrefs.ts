export type RoutinesStack = "drawer" | "more";

/** Canonical routine detail owned by the Workspace tab. */
export function routineDetailHref(_stack: RoutinesStack, id: string): string {
  return `/routines/${encodeURIComponent(id)}`;
}

/** Canonical task detail owned by the Workspace tab. */
export function routineTaskHref(_stack: RoutinesStack, issueId: string): string {
  return `/tasks/${encodeURIComponent(issueId)}`;
}

export function routineListHref(_stack: RoutinesStack): string {
  return "/routines";
}
