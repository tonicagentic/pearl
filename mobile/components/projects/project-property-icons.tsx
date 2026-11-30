import type { ReactNode } from "react";
import Svg, { Circle, Line, Path, Rect } from "react-native-svg";

const HEX =
  "M12 2.5 19.5 7v10L12 21.5 4.5 17V7L12 2.5Z";

function HexFrame({
  color,
  dashed = false,
  size = 18,
  children,
}: {
  readonly color: string;
  readonly dashed?: boolean;
  readonly size?: number;
  readonly children?: ReactNode;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={HEX}
        stroke={color}
        strokeWidth={1.75}
        strokeLinejoin="round"
        strokeDasharray={dashed ? "2.5 2" : undefined}
      />
      {children}
    </Svg>
  );
}

/** Linear-inspired backlog: dashed hexagon + center dot. */
export function StatusBacklogIcon({
  color = "#f97316",
  size = 18,
}: {
  readonly color?: string;
  readonly size?: number;
}) {
  return (
    <HexFrame color={color} dashed size={size}>
      <Circle cx={12} cy={12} r={1.6} fill={color} />
    </HexFrame>
  );
}

/** Empty solid hexagon. */
export function StatusPlannedIcon({
  color = "#8e8e93",
  size = 18,
}: {
  readonly color?: string;
  readonly size?: number;
}) {
  return <HexFrame color={color} size={size} />;
}

/** Half-divided hexagon. */
export function StatusInProgressIcon({
  color = "#eab308",
  size = 18,
}: {
  readonly color?: string;
  readonly size?: number;
}) {
  return (
    <HexFrame color={color} size={size}>
      <Line
        x1={12}
        y1={4}
        x2={12}
        y2={20}
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
      />
    </HexFrame>
  );
}

/** Soft-filled hexagon for ongoing. */
export function StatusOngoingIcon({
  color = "#3b82f6",
  size = 18,
}: {
  readonly color?: string;
  readonly size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={HEX}
        stroke={color}
        strokeWidth={1.75}
        strokeLinejoin="round"
        fill={`${color}33`}
      />
      <Circle cx={12} cy={12} r={2.2} fill={color} />
    </Svg>
  );
}

/** Hexagon with check. */
export function StatusCompletedIcon({
  color = "#8b5cf6",
  size = 18,
}: {
  readonly color?: string;
  readonly size?: number;
}) {
  return (
    <HexFrame color={color} size={size}>
      <Path
        d="M8.5 12.2 10.8 14.5 15.5 9.5"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </HexFrame>
  );
}

/** Hexagon with X. */
export function StatusCanceledIcon({
  color = "#636366",
  size = 18,
}: {
  readonly color?: string;
  readonly size?: number;
}) {
  return (
    <HexFrame color={color} size={size}>
      <Path
        d="M9.5 9.5 14.5 14.5M14.5 9.5 9.5 14.5"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
      />
    </HexFrame>
  );
}

/** Three horizontal dashes. */
export function PriorityNoneIcon({
  color = "#8e8e93",
  size = 18,
}: {
  readonly color?: string;
  readonly size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line
        x1={6}
        y1={9}
        x2={18}
        y2={9}
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Line
        x1={6}
        y1={12}
        x2={18}
        y2={12}
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Line
        x1={6}
        y1={15}
        x2={18}
        y2={15}
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** Filled square with exclamation. */
export function PriorityUrgentIcon({
  color = "#1c1c1e",
  size = 18,
}: {
  readonly color?: string;
  readonly size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={5} y={5} width={14} height={14} rx={3} fill={color} />
      <Path
        d="M12 8.5v4.5"
        stroke="#ffffff"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Circle cx={12} cy={15.5} r={1.1} fill="#ffffff" />
    </Svg>
  );
}

/** 3-bar signal; `level` is 1–3 filled bars. */
export function PrioritySignalIcon({
  level,
  color = "#1c1c1e",
  muted = "#c7c7cc",
  size = 18,
}: {
  readonly level: 1 | 2 | 3;
  readonly color?: string;
  readonly muted?: string;
  readonly size?: number;
}) {
  const bars = [
    { x: 5, h: 6, filled: level >= 1 },
    { x: 10.5, h: 10, filled: level >= 2 },
    { x: 16, h: 14, filled: level >= 3 },
  ] as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {bars.map((bar) => (
        <Rect
          key={bar.x}
          x={bar.x}
          y={19 - bar.h}
          width={3}
          height={bar.h}
          rx={1}
          fill={bar.filled ? color : muted}
        />
      ))}
    </Svg>
  );
}
