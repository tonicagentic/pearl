export type HomeOverviewPage = "today" | "projects" | "goals";

export type HomeOverviewPageDef = {
  readonly key: HomeOverviewPage;
  readonly label: string;
};

export const HOME_OVERVIEW_PAGES: readonly HomeOverviewPageDef[] = [
  { key: "today", label: "Today" },
  { key: "projects", label: "Projects" },
  { key: "goals", label: "Goals" },
] as const;

export const HOME_OVERVIEW_PAGE_COUNT = HOME_OVERVIEW_PAGES.length;
