import { cn } from "@/lib/utils";

/**
 * Corner + divider classes for a row inside a muted grouped list
 * (goals, tasks, library).
 */
export function groupedRowClassName({
  index,
  total,
  bottomMarginClass = "mb-4",
}: {
  readonly index: number;
  readonly total: number;
  readonly bottomMarginClass?: string;
}): string {
  const first = index === 0;
  const last = index === total - 1;
  return cn(
    "overflow-hidden bg-muted/35",
    first ? "rounded-t-2xl" : "border-t border-border/40",
    last ? cn("rounded-b-2xl", bottomMarginClass) : null,
  );
}
