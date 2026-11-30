import { HOME_OVERVIEW_PAGE_COUNT } from "@/components/home/home-overview-pages";

/** Buffer layout: [last, ...pages, first] — start scrolled to slot 1. */
export const HOME_OVERVIEW_LOOP_START = 1;

export function homeOverviewBufferLength(): number {
  return HOME_OVERVIEW_PAGE_COUNT + 2;
}

export function logicalToBufferIndex(logical: number): number {
  return logical + 1;
}

export function bufferToLogicalIndex(buffer: number): number {
  if (buffer <= 0) return HOME_OVERVIEW_PAGE_COUNT - 1;
  if (buffer >= HOME_OVERVIEW_PAGE_COUNT + 1) return 0;
  return buffer - 1;
}

/**
 * After a user settles on a buffer slot, return the silent jump target when
 * they landed on a clone edge; otherwise null.
 */
export function homeOverviewLoopReset(
  bufferIndex: number,
): number | null {
  if (bufferIndex <= 0) return HOME_OVERVIEW_PAGE_COUNT;
  if (bufferIndex >= HOME_OVERVIEW_PAGE_COUNT + 1) return 1;
  return null;
}
