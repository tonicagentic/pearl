/** Shared quick-path / pre-TTFB connecting copy for web and mobile. */

export const QUICK_CONNECTING_LABEL = "Thinking…";
export const QUICK_STILL_CONNECTING_LABEL = "Still connecting…";
/** Wall-clock wait before upgrading Thinking… → Still connecting… on stalled transport. */
export const QUICK_CONNECTING_LATE_MS = 7000;

/**
 * Schedule a late connecting label. Call `cancel` on first delta/tool/settle.
 */
export function scheduleConnectingLateLabel(
  onLate: () => void,
  ms: number = QUICK_CONNECTING_LATE_MS,
): () => void {
  const timer = setTimeout(onLate, ms);
  return () => clearTimeout(timer);
}
