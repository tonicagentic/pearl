import {
  COMPOSER_COLLAPSED_SHELL_HEIGHT,
  COMPOSER_MINIMIZED_BOTTOM_GAP,
} from "@/components/assistant-ui/elements/composer-morph";
import { homeTabBarBottomPadding } from "@/components/home/home-overview-pages";

/** Icon row above the home indicator. Composer closed-padding adds this. */
export const HOME_TAB_BAR_ROW = 48;

/** The fixed part of Pearl's floating tab bar, including the home indicator. */
export function homeTabBarHeight(bottomInset: number): number {
  return HOME_TAB_BAR_ROW + homeTabBarBottomPadding(bottomInset);
}

/** Clear vertical gap between the collapsed composer bottom and the tab row top. */
export const HOME_TAB_BAR_COMPOSER_GAP = 10;

/** Closed floating composer: tab bar stack + gap (matches {@link ComposerDock}). */
export function homeChatComposerClosedBottom(bottomInset: number): number {
  return homeTabBarHeight(bottomInset) + HOME_TAB_BAR_COMPOSER_GAP;
}

/** Collapsed composer shell height (matches thread-composer shellStyle padding). */
export const HOME_CHAT_COMPOSER_COLLAPSED_SHELL = COMPOSER_COLLAPSED_SHELL_HEIGHT;

/**
 * Solid frost band so the dissolve sits centered on the collapsed composer pill.
 * {@link HOME_TAB_BAR_FADE} sits above this; together they should cover the overlay.
 */
export function homeChatFrostSolidCenteredOnComposer(
  bottomInset: number,
  composerBottomExtra: number,
  fadeLength: number,
): number {
  const composerShellBottom =
    composerBottomExtra > 0
      ? homeChatComposerClosedBottom(bottomInset)
      : Math.max(COMPOSER_MINIMIZED_BOTTOM_GAP, bottomInset - 8);
  const composerMid =
    composerShellBottom + HOME_CHAT_COMPOSER_COLLAPSED_SHELL / 2;
  const minSolid =
    composerBottomExtra > 0 ? homeTabBarHeight(bottomInset) : 0;
  return Math.max(minSolid, composerMid - fadeLength / 2);
}

/** @deprecated Use {@link homeChatFrostSolidCenteredOnComposer} + measured overlay. */
export function homeChatBottomFrostSolidHeight(
  bottomInset: number,
  composerBottomExtra: number,
): number {
  if (composerBottomExtra <= 0) return 0;
  return (
    homeTabBarBottomPadding(bottomInset) +
    composerBottomExtra +
    HOME_TAB_BAR_COMPOSER_GAP +
    HOME_CHAT_COMPOSER_COLLAPSED_SHELL
  );
}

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
  if (/^\/wiki\/[^/]+/.test(path)) return true;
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