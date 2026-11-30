import { LIQUID_GLASS_ADD_FAB_CLEARANCE } from "@/components/ui/liquid-glass-add-fab";
import { TASK_MAGIC_PLUS_CLEARANCE } from "@/components/tasks/task-magic-plus-fab";

/** Bottom padding so LegendList rows clear a liquid-glass Add FAB. */
export function hubListContentBottom(
  opts: { readonly withFab?: boolean; readonly extra?: number } = {},
): number {
  const extra = opts.extra ?? 24;
  if (opts.withFab === false) return extra;
  return extra + LIQUID_GLASS_ADD_FAB_CLEARANCE;
}

/** Bottom padding for task hubs that use TaskMagicPlusFab. */
export function taskHubContentBottom(
  opts: { readonly allowCreate?: boolean; readonly extra?: number } = {},
): number {
  const extra = opts.extra ?? 24;
  if (opts.allowCreate === false) return extra;
  return TASK_MAGIC_PLUS_CLEARANCE;
}
