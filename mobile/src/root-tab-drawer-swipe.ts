/** Bottom-tab roots where a full-width pan can drive the drawer (not pushed stacks). */
const ROOT_TAB_OVERVIEW_PATHS = new Set([
  "/",
  "/projects",
  "/feed",
  "/workspace",
]);

export function isRootTabOverviewPath(pathname: string): boolean {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  return ROOT_TAB_OVERVIEW_PATHS.has(path);
}