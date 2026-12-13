export type HomeOverviewPage = "chat" | "jobs" | "goals" | "more";

export type HomeOverviewPageDef = {
  readonly key: HomeOverviewPage;
  readonly label: string;
};

/** Ordered home overview destinations (matches bottom tab order). */
export const HOME_OVERVIEW_PAGES: readonly HomeOverviewPageDef[] = [
  { key: "chat", label: "Home" },
  { key: "jobs", label: "Jobs" },
  { key: "goals", label: "Goals" },
  { key: "more", label: "More" },
];

export const HOME_OVERVIEW_PAGE_COUNT = HOME_OVERVIEW_PAGES.length;

export function homeOverviewIndexForKey(key: HomeOverviewPage): number {
  const index = HOME_OVERVIEW_PAGES.findIndex((page) => page.key === key);
  return index >= 0 ? index : 0;
}

/** Bottom pad above the home indicator — tucks closer on Face ID phones. */
export function homeTabBarBottomPadding(bottomInset: number): number {
  return Math.max(bottomInset - 10, 8);
}

/** Horizontal offset for the docked tab bar’s sliding active pill. */
export function tabPillOffset(input: {
  readonly rowWidth: number;
  readonly index: number;
  readonly pillWidth?: number;
}): number {
  const count = HOME_OVERVIEW_PAGE_COUNT;
  if (input.rowWidth <= 0 || count <= 0) return 0;
  const slot = input.rowWidth / count;
  const pill = input.pillWidth ?? 48;
  const clamped = Math.max(0, Math.min(input.index, count - 1));
  return clamped * slot + (slot - pill) / 2;
}
