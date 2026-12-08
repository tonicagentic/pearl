import {
  HOME_TAB_BAR_FADE,
  HOME_TAB_BAR_ROW,
} from "@/components/home/home-tab-bar";
import { LIQUID_GLASS_ADD_FAB_CLEARANCE } from "@/components/ui/liquid-glass-add-fab";
import { TASK_MAGIC_PLUS_CLEARANCE } from "@/components/tasks/task-magic-plus-fab";

/** Bottom padding so LegendList rows clear the tab bar and an Add FAB. */
export function hubListContentBottom(
  opts: { readonly withFab?: boolean; readonly extra?: number } = {},
): number {
  const extra = (opts.extra ?? 24) + HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE;
  if (opts.withFab === false) return extra;
  return extra + LIQUID_GLASS_ADD_FAB_CLEARANCE;
}

/** Bottom padding for task hubs that use TaskMagicPlusFab. */
export function taskHubContentBottom(
  opts: { readonly allowCreate?: boolean; readonly extra?: number } = {},
): number {
  const extra = opts.extra ?? 24;
  if (opts.allowCreate === false) {
    return extra + HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE;
  }
  return TASK_MAGIC_PLUS_CLEARANCE + HOME_TAB_BAR_ROW + HOME_TAB_BAR_FADE;
}
