export type ResponsibilityStack = "drawer" | "more";

/** Canonical responsibility detail owned by the Workspace tab. */
export function responsibilityDetailHref(
  _stack: ResponsibilityStack,
  id: string,
): string {
  return `/responsibilities/${encodeURIComponent(id)}`;
}

/** Canonical task detail owned by the Goals tab. */
export function responsibilityTaskHref(
  _stack: ResponsibilityStack,
  issueId: string,
): string {
  return `/tasks/${encodeURIComponent(issueId)}`;
}

export function responsibilityListHref(_stack: ResponsibilityStack): string {
  return "/responsibilities";
}
