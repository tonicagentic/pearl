"use client";

import { cn } from "@/lib/utils";

export type HorizontalBarItem = {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly valueLabel: string;
  readonly color?: string;
  readonly muted?: boolean;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly onSelect?: () => void;
};

/** Labeled horizontal bars scaled to the max absolute value in the list. */
export function HorizontalBarList({
  items,
  className,
  trackClassName,
  empty,
}: {
  readonly items: readonly HorizontalBarItem[];
  readonly className?: string;
  readonly trackClassName?: string;
  readonly empty?: string;
}) {
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));

  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {empty ?? "Nothing to chart yet."}
      </p>
    );
  }

  return (
    <ul className={cn("flex flex-col gap-2.5", className)}>
      {items.map((item) => {
        const widthPct = Math.max(
          0,
          Math.min(100, (Math.abs(item.value) / max) * 100),
        );
        const body = (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span
                className={cn(
                  "truncate text-sm",
                  item.selected
                    ? "font-medium text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {item.label}
              </span>
              <span className="shrink-0 text-sm tabular-nums text-foreground">
                {item.valueLabel}
              </span>
            </div>
            <div
              className={cn(
                "mt-1 h-2 overflow-hidden rounded-full bg-muted/70",
                trackClassName,
              )}
            >
              <div
                className="h-full rounded-full transition-[width] duration-300 ease-out"
                style={{
                  width: `${widthPct}%`,
                  background:
                    item.color ?? "var(--foreground, currentColor)",
                  opacity: item.muted ? 0.35 : 0.85,
                }}
              />
            </div>
          </>
        );

        if (item.onSelect) {
          return (
            <li key={item.id}>
              <button
                type="button"
                disabled={item.disabled}
                onClick={item.onSelect}
                className={cn(
                  "w-full rounded-md px-1 py-1 text-left",
                  item.selected && "bg-muted/60",
                  !item.disabled && "hover:bg-muted/40",
                  item.disabled && "cursor-default opacity-50",
                )}
              >
                {body}
              </button>
            </li>
          );
        }

        return (
          <li key={item.id} className="px-1">
            {body}
          </li>
        );
      })}
    </ul>
  );
}
