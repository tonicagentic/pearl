export type HomeOverviewPage = "chat" | "projects" | "goals" | "more";

export type HomeOverviewPageDef = {
  readonly key: HomeOverviewPage;
  readonly label: string;
};

/** Empty-home tabs. More is a card grid for the rest of the workspace. */
export const HOME_OVERVIEW_PAGES: readonly HomeOverviewPageDef[] = [
  { key: "chat", label: "Home" },
  { key: "projects", label: "Projects" },
  { key: "goals", label: "Goals" },
  { key: "more", label: "More" },
];

export const HOME_OVERVIEW_PAGE_COUNT = HOME_OVERVIEW_PAGES.length;

export function homeOverviewIndexForKey(key: HomeOverviewPage): number {
  const index = HOME_OVERVIEW_PAGES.findIndex((page) => page.key === key);
  return index >= 0 ? index : 0;
}
