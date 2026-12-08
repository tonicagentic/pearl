"use client";

import { useMemo } from "react";

import { cn } from "@/lib/utils";

export type VerticalBarDueUrgency =
  | "overdue"
  | "due_soon"
  | "upcoming"
  | "filed";

export type VerticalBarItem = {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly valueLabel?: string;
  readonly color?: string;
  readonly muted?: boolean;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly onSelect?: () => void;
  /** Tax due-date marker under this month. */
  readonly due?: {
    readonly urgency: VerticalBarDueUrgency;
    readonly title: string;
    readonly amountLabel?: string;
  };
};

function dueFill(urgency: VerticalBarDueUrgency): string {
  switch (urgency) {
    case "overdue":
      return "#ef4444";
    case "due_soon":
      return "#f59e0b";
    case "filed":
      return "#10b981";
    default:
      return "var(--muted-foreground, #737373)";
  }
}

/** Column chart with category labels on the x-axis. */
export function VerticalBarChart({
  items,
  className,
  empty,
  height = 188,
}: {
  readonly items: readonly VerticalBarItem[];
  readonly className?: string;
  readonly empty?: string;
  readonly height?: number;
}) {
  const hasDueDots = items.some((i) => i.due);
  const hasDueAmounts = items.some((i) => i.due?.amountLabel);

  const layout = useMemo(() => {
    const width = 560;
    const padL = 4;
    const padR = 4;
    const padT = 8;
    const padB = hasDueAmounts ? 52 : hasDueDots ? 40 : 28;
    const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;
    const gap = items.length > 8 ? 3 : 6;
    const barW = Math.max(
      6,
      (innerW - gap * Math.max(0, items.length - 1)) / Math.max(1, items.length),
    );

    const bars = items.map((item, i) => {
      const h = (Math.abs(item.value) / max) * innerH;
      const x = padL + i * (barW + gap);
      const y = padT + innerH - h;
      return {
        item,
        x,
        y,
        width: barW,
        height: Math.max(h, item.value === 0 ? 0 : 2),
        cx: x + barW / 2,
      };
    });

    return { width, height, padT, padB, innerH, bars, barW };
  }, [items, height, hasDueDots, hasDueAmounts]);

  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {empty ?? "Nothing to chart yet."}
      </p>
    );
  }

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="h-auto w-full"
        role="img"
        aria-label="Bar chart by month"
      >
        {layout.bars.map(({ item, x, y, width, height: barH, cx }) => {
          const fill = item.color ?? "var(--chart-1, #3d6b5a)";
          const handleActivate = () => {
            if (item.disabled || !item.onSelect) return;
            item.onSelect();
          };
          const tip = [
            item.label,
            item.valueLabel ? item.valueLabel : null,
            item.due
              ? `${item.due.title}${item.due.amountLabel ? ` · ${item.due.amountLabel}` : ""}`
              : null,
          ]
            .filter(Boolean)
            .join(": ");
          return (
            <g key={item.id}>
              <rect
                x={x}
                y={y}
                width={width}
                height={barH}
                rx={2}
                fill={fill}
                opacity={
                  item.muted || item.disabled ? 0.28 : item.selected ? 1 : 0.82
                }
                className={
                  item.onSelect && !item.disabled ? "cursor-pointer" : undefined
                }
                onClick={handleActivate}
                role={item.onSelect ? "button" : undefined}
                tabIndex={item.onSelect && !item.disabled ? 0 : undefined}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleActivate();
                  }
                }}
              >
                <title>{tip}</title>
              </rect>
              {item.selected ? (
                <rect
                  x={x}
                  y={layout.padT + layout.innerH + 2}
                  width={width}
                  height={2}
                  rx={1}
                  className="fill-foreground"
                />
              ) : null}
              {item.due ? (
                <>
                  <circle
                    cx={cx}
                    cy={layout.padT + layout.innerH + 11}
                    r={3.5}
                    fill={dueFill(item.due.urgency)}
                  >
                    <title>
                      {item.due.title}
                      {item.due.amountLabel
                        ? ` · ${item.due.amountLabel}`
                        : ""}
                    </title>
                  </circle>
                  {item.due.amountLabel ? (
                    <text
                      x={cx}
                      y={layout.padT + layout.innerH + 24}
                      textAnchor="middle"
                      style={{
                        fontSize: 9,
                        fontWeight: 500,
                        fill: dueFill(item.due.urgency),
                      }}
                    >
                      {item.due.amountLabel}
                    </text>
                  ) : null}
                </>
              ) : null}
              <text
                x={cx}
                y={layout.height - 8}
                textAnchor="middle"
                className={
                  item.selected ? "fill-foreground" : "fill-muted-foreground"
                }
                style={{
                  fontSize: 10,
                  fontWeight: item.selected ? 600 : 400,
                }}
              >
                {item.label}
              </text>
            </g>
          );
        })}
      </svg>
      {hasDueDots ? (
        <p className="text-[11px] text-muted-foreground">
          Dots mark tax dues
          {hasDueAmounts ? " with estimated amounts due" : ""}.
        </p>
      ) : null}
    </div>
  );
}
