export type ResponsibilityStack = "drawer" | "more";

/** Detail push that stays on the stack that opened the list. */
export function responsibilityDetailHref(
  stack: ResponsibilityStack,
  id: string,
): string {
  const encoded = encodeURIComponent(id);
  return stack === "more"
    ? `/more/responsibilities/${encoded}`
    : `/responsibilities/${encoded}`;
}

/**
 * Task push on the same stack as the routine.
 * More already lives on the home stack, which owns `/task/[id]`.
 */
export function responsibilityTaskHref(
  stack: ResponsibilityStack,
  issueId: string,
): string {
  const encoded = encodeURIComponent(issueId);
  return stack === "more"
    ? `/task/${encoded}`
    : `/responsibilities/task/${encoded}`;
}

export function responsibilityListHref(stack: ResponsibilityStack): string {
  return stack === "more" ? "/more/responsibilities" : "/responsibilities";
}
