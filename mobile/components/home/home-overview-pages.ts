import { FINANCES_ENABLED } from "@/src/feature-flags";

export type HomeOverviewPage =
  | "today"
  | "projects"
  | "goals"
  | "tasks"
  | "automations"
  | "library"
  | "finances";

export type HomeOverviewPageDef = {
  readonly key: HomeOverviewPage;
  readonly label: string;
};

const ALL_HOME_OVERVIEW_PAGES: readonly HomeOverviewPageDef[] = [
  { key: "today", label: "Today" },
  { key: "projects", label: "Projects" },
  { key: "goals", label: "Goals" },
  { key: "tasks", label: "Tasks" },
  { key: "automations", label: "Automations" },
  { key: "library", label: "Library" },
  { key: "finances", label: "Finances" },
] as const;

/** Visible home carousel pages (Finances gated until the hub is App Store–ready). */
export const HOME_OVERVIEW_PAGES: readonly HomeOverviewPageDef[] =
  ALL_HOME_OVERVIEW_PAGES.filter(
    (page) => page.key !== "finances" || FINANCES_ENABLED,
  );

export const HOME_OVERVIEW_PAGE_COUNT = HOME_OVERVIEW_PAGES.length;

export function homeOverviewIndexForKey(key: HomeOverviewPage): number {
  const index = HOME_OVERVIEW_PAGES.findIndex((page) => page.key === key);
  return index >= 0 ? index : 0;
}
