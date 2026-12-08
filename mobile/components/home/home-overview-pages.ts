export type HomeOverviewPage = "chat" | "projects" | "goals";

export type HomeOverviewPageDef = {
  readonly key: HomeOverviewPage;
  readonly label: string;
};

/** Empty-home tabs. Tasks, Automations, Library, and Finances live under More. */
export const HOME_OVERVIEW_PAGES: readonly HomeOverviewPageDef[] = [
  { key: "chat", label: "Home" },
  { key: "projects", label: "Projects" },
  { key: "goals", label: "Goals" },
];

export const HOME_OVERVIEW_PAGE_COUNT = HOME_OVERVIEW_PAGES.length;

export function homeOverviewIndexForKey(key: HomeOverviewPage): number {
  const index = HOME_OVERVIEW_PAGES.findIndex((page) => page.key === key);
  return index >= 0 ? index : 0;
}
