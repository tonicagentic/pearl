import { forwardRef } from "react";
import Svg, { Path, Rect } from "react-native-svg";
import type { LucideIcon, LucideProps } from "@/components/ui/icons";

/**
 * Durable-loop workflow icon for Jobs (two square nodes in a clockwise cycle
 * with upward/downward directional arrows). Matches Lucide's 24×24 stroke grid.
 */
export const JobsLoopIcon = forwardRef<Svg, LucideProps>(function JobsLoopIcon(
  {
    color = "currentColor",
    size = 24,
    strokeWidth = 2,
    absoluteStrokeWidth,
    ...rest
  },
  ref,
) {
  const numericSize = typeof size === "number" ? size : Number(size) || 24;
  const computedStrokeWidth = absoluteStrokeWidth
    ? (Number(strokeWidth) * 24) / numericSize
    : strokeWidth;

  return (
    <Svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={computedStrokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {/* Top node */}
      <Rect x={8.5} y={2.5} width={4.5} height={4.5} rx={0.75} />
      {/* Top-left elbow into top node */}
      <Path d="M4.5 7.5V4.75H8.5" />
      {/* Top-right flow + downward arrow */}
      <Path d="M13 4.75H19.5V14" />
      <Path d="M16.75 11.25L19.5 14L22.25 11.25" />

      {/* Bottom node (180° mirror) */}
      <Rect x={11} y={17} width={4.5} height={4.5} rx={0.75} />
      {/* Bottom-right elbow into bottom node */}
      <Path d="M19.5 16.5V19.25H15.5" />
      {/* Bottom-left flow + upward arrow */}
      <Path d="M11 19.25H4.5V10" />
      <Path d="M1.75 12.75L4.5 10L7.25 12.75" />
    </Svg>
  );
}) as LucideIcon;
