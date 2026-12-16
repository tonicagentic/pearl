/** Icon row above the home indicator. Composer closed-padding adds this. */
export const HOME_TAB_BAR_ROW = 48;

/** Clear vertical gap between the collapsed composer bottom and the tab row top. */
export const HOME_TAB_BAR_COMPOSER_GAP = 10;

const EDITOR_EXACT = new Set([
  "/automations/new",
  "/automations/edit",
  "/scheduled-jobs/new",
  "/scheduled-jobs/edit",
  "/library/file",
]);

/**
 * Editors take the full screen. Lists, hubs, threads, and detail views keep
 * the tab bar.
 */
export function isEditorPath(pathname: string): boolean {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  if (EDITOR_EXACT.has(path)) return true;
  if (/^\/notes\/[^/]+/.test(path)) return true;
  if (/^\/note\/[^/]+/.test(path)) return true;
  if (/^\/goals\/note\/[^/]+/.test(path)) return true;
  if (/^\/projects\/[^/]+\/notes\/[^/]+/.test(path)) return true;
  if (/^\/projects\/[^/]+\/files\/[^/]+/.test(path)) return true;
  return false;
}

/** Closed-composer lift so the dock clears the tab row. Zero off the bar on editors and pushed /chat. */
export function tabBarInsetForPath(pathname: string): number {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  if (path.startsWith("/settings") || path.startsWith("/sign-in")) return 0;
  if (path === "/chat" || path.startsWith("/chat/")) return 0;
  if (isEditorPath(path)) return 0;
  return HOME_TAB_BAR_ROW;
}

/** Hide the persistent tab bar on pushed chat routes; embedded home chat keeps tabs. */
export function isTabBarHiddenForPath(pathname: string): boolean {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  return path === "/chat" || path.startsWith("/chat/");
}