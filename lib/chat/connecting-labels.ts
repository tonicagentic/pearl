/** Shared connecting copy for web and mobile. */

export const CONNECTING_LABEL = "Thinking…";
export const STILL_CONNECTING_LABEL = "Still connecting…";
/** Wall-clock wait before upgrading Thinking… → Still connecting… on stalled transport. */
export const CONNECTING_LATE_MS = 7000;

/**
 * Schedule a late connecting label. Call `cancel` on first delta/tool/settle.
 */
export function scheduleConnectingLateLabel(
  onLate: () => void,
  ms: number = CONNECTING_LATE_MS,
): () => void {
  const timer = setTimeout(onLate, ms);
  return () => clearTimeout(timer);
}
