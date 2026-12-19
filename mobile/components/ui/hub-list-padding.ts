import {
  HOME_TAB_BAR_FADE,
  HOME_TAB_BAR_ROW,
} from "@/components/home/home-tab-bar";
import { LIQUID_GLASS_ADD_FAB_CLEARANCE } from "@/components/ui/liquid-glass-add-fab";
import { TASK_MAGIC_PLUS_CLEARANCE } from "@/components/tasks/task-magic-plus-fab";

/** Gap below the liquid-glass nav before the first hub row (home tabs, wrapBody=false). */
export const HOME_HUB_NAV_GAP = 4;

export function homeHubContentPaddingTop(headerHeight: number): number {
  return headerHeight + HOME_HUB_NAV_GAP;
}

/**
 * Home hub lists pad by `homeHubContentPaddingTop`; UIKit `automatic` would double-count
 * the nav inset when the header is layout-transparent.
 */
export function hubHomeScrollInsetAdjustment(
  contentTop?: number,
): "automatic" | "never" {
  return contentTop != null ? "never" : "automatic";
}

/** Both drawer and home scenes overlay the tab bar. Insets are handled by the scroll view. */
export function hubListContentBottom(
  opts: { readonly withFab?: boolean; readonly extra?: number } = {},
): number {
  const fab = opts.withFab ? LIQUID_GLASS_ADD_FAB_CLEARANCE : 0;
  return HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE + (opts.extra ?? 24) + fab;
}

/** Bottom padding for task hubs that use TaskMagicPlusFab. */
export function taskHubContentBottom(
  opts: { readonly allowCreate?: boolean; readonly extra?: number } = {},
): number {
  return hubListContentBottom({
    extra: opts.allowCreate === false ? opts.extra : Math.max(TASK_MAGIC_PLUS_CLEARANCE, opts.extra ?? 0),
  });
}
