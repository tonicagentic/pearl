import type { TabGroup } from "@/src/tab-owned-href";

export type HomeOverviewPage = "chat" | "jobs" | "feed" | "more";

export type HomeOverviewPageDef = {
  readonly key: HomeOverviewPage;
  readonly label: string;
  readonly group: TabGroup;
  readonly root: string;
};

/** Ordered home overview destinations (matches bottom tab order). */
export const HOME_OVERVIEW_PAGES: readonly HomeOverviewPageDef[] = [
  { key: "chat", label: "Chat", group: "(home)", root: "/" },
  { key: "feed", label: "Feed", group: "(feed)", root: "/feed" },
  { key: "jobs", label: "Projects", group: "(projects)", root: "/projects" },
  { key: "more", label: "Workspace", group: "(workspace)", root: "/workspace" },
];

export const HOME_OVERVIEW_PAGE_COUNT = HOME_OVERVIEW_PAGES.length;

export function homeOverviewIndexForKey(key: HomeOverviewPage): number {
  const index = HOME_OVERVIEW_PAGES.findIndex((page) => page.key === key);
  return index >= 0 ? index : 0;
}

export const HOME_TAB_PILL_WIDTH = 66;
export const HOME_TAB_PILL_HEIGHT = 44;
export const HOME_TAB_MAX_TRACK_WIDTH = 312;
export const HOME_TAB_MIN_EDGE_PADDING = 16;
export const HOME_TAB_MAX_EDGE_PADDING = 40;

/** Bottom pad above the home indicator — keeps the 44pt capsule ~30pt from the bottom edge. */
export function homeTabBarBottomPadding(bottomInset: number): number {
  return Math.max(bottomInset - 6, 8);
}

/**
 * Centered four-slot track inside the full-width tab row.
 * Keeps icons comfortably grouped (78pt slots on 393pt phones) with zero dead
 * gaps between touch areas during horizontal scrubbing.
 */
export function tabTrackGeometry(rowWidth: number): {
  readonly trackPadding: number;
  readonly trackWidth: number;
  readonly slotWidth: number;
} {
  const count = HOME_OVERVIEW_PAGE_COUNT;
  if (rowWidth <= 0 || count <= 0) {
    return { trackPadding: 0, trackWidth: 0, slotWidth: 0 };
  }
  const desiredPadding = (rowWidth - HOME_TAB_MAX_TRACK_WIDTH) / 2;
  const maxFitPadding = Math.max(0, (rowWidth - count) / 2);
  const trackPadding = Math.min(
    maxFitPadding,
    Math.max(
      HOME_TAB_MIN_EDGE_PADDING,
      Math.min(HOME_TAB_MAX_EDGE_PADDING, desiredPadding),
    ),
  );
  const trackWidth = Math.max(0, rowWidth - trackPadding * 2);
  return {
    trackPadding,
    trackWidth,
    slotWidth: trackWidth / count,
  };
}

/** Horizontal center of a tab slot in tab-row coordinates. */
export function tabSlotCenter(rowWidth: number, index: number): number {
  const count = HOME_OVERVIEW_PAGE_COUNT;
  if (rowWidth <= 0 || count <= 0) return 0;
  const { trackPadding, slotWidth } = tabTrackGeometry(rowWidth);
  const clamped = Math.max(0, Math.min(index, count - 1));
  return trackPadding + (clamped + 0.5) * slotWidth;
}

/** Horizontal offset for the docked tab bar’s sliding active pill. */
export function tabPillOffset(input: {
  readonly rowWidth: number;
  readonly index: number;
  readonly pillWidth?: number;
}): number {
  const count = HOME_OVERVIEW_PAGE_COUNT;
  if (input.rowWidth <= 0 || count <= 0) return 0;
  const pill = input.pillWidth ?? HOME_TAB_PILL_WIDTH;
  return tabSlotCenter(input.rowWidth, input.index) - pill / 2;
}

/** Map a touch X position (relative to the tab row) to the nearest tab slot index. */
export function tabIndexForX(rowWidth: number, x: number): number {
  const count = HOME_OVERVIEW_PAGE_COUNT;
  if (rowWidth <= 0 || count <= 0) return 0;
  const { trackPadding, slotWidth } = tabTrackGeometry(rowWidth);
  if (slotWidth <= 0) return 0;
  const raw = Math.floor((x - trackPadding) / slotWidth);
  return Math.max(0, Math.min(count - 1, raw));
}

/** Map a touch X position to continuous clamped progress `0..(count - 1)` between slot centers. */
export function tabProgressForX(rowWidth: number, x: number): number {
  const count = HOME_OVERVIEW_PAGE_COUNT;
  if (rowWidth <= 0 || count <= 1) return 0;
  const { trackPadding, slotWidth } = tabTrackGeometry(rowWidth);
  if (slotWidth <= 0) return 0;
  const firstCenter = trackPadding + slotWidth / 2;
  const raw = (x - firstCenter) / slotWidth;
  return Math.max(0, Math.min(count - 1, raw));
}
