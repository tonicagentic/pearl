/** True when newly appended events can open or close a person-wait. */
export function eventsMayChangeWait(
  previous: readonly unknown[],
  next: readonly unknown[],
): boolean {
  if (next === previous) return false;
  if (next.length < previous.length) return true;
  for (let i = previous.length; i < next.length; i += 1) {
    const type = (next[i] as { readonly type?: string } | undefined)?.type;
    if (
      typeof type === "string" &&
      (type.startsWith("interaction.") ||
        type.startsWith("response.") ||
        type.startsWith("tool.") ||
        type === "turn.settled" ||
        type === "session.ended")
    ) {
      return true;
    }
  }
  return false;
}