import { LIQUID_GLASS_ADD_FAB_CLEARANCE } from "@/components/ui/liquid-glass-add-fab";
import { TASK_MAGIC_PLUS_CLEARANCE } from "@/components/tasks/task-magic-plus-fab";

/** Gap below layout-transparent navigation chrome. */
export const HUB_NAV_GAP = 4;

export function hubContentPaddingTop(headerHeight: number): number {
  return headerHeight + HUB_NAV_GAP;
}

/**
 * Hubs with an explicit top pad must opt out or UIKit would double-count
 * the nav inset when the header is layout-transparent.
 */
export function hubScrollInsetAdjustment(
  contentTop?: number,
): "automatic" | "never" {
  return contentTop != null ? "never" : "automatic";
}

/** Native tabs supply their own scroll insets; this is content-only clearance. */
export function hubListContentBottom(
  opts: { readonly withFab?: boolean; readonly extra?: number } = {},
): number {
  const fab = opts.withFab ? LIQUID_GLASS_ADD_FAB_CLEARANCE : 0;
  return (opts.extra ?? 24) + fab;
}

/** Bottom padding for task hubs that use TaskMagicPlusFab. */
export function taskHubContentBottom(
  opts: { readonly allowCreate?: boolean; readonly extra?: number } = {},
): number {
  return hubListContentBottom({
    extra: opts.allowCreate === false ? opts.extra : Math.max(TASK_MAGIC_PLUS_CLEARANCE, opts.extra ?? 0),
  });
}
