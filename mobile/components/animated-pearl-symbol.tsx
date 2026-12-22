import { useCallback, useSyncExternalStore } from "react";
import Svg, { Path } from "react-native-svg";

import {
  getPearlMotionFrame,
  PEARL_MOTION_PATHS,
  PEARL_MOTION_SEQUENCE,
  subscribePearlMotion,
} from "@/src/pearl-motion";

/**
 * Pearl's Figma-authored 10fps cel animation.
 *
 * The motion file uses HOLD keyframes, so swapping exact vector silhouettes
 * every 100ms is more faithful than interpolating between paths.
 */
export function AnimatedPearlSymbol({
  animate = true,
  color = "#FFFFFF",
  size = 184,
}: {
  readonly animate?: boolean;
  readonly color?: string;
  readonly size?: number;
}) {
  const subscribe = useCallback(
    (listener: () => void) =>
      animate ? subscribePearlMotion(listener) : () => {},
    [animate],
  );
  const timelineFrame = useSyncExternalStore(
    subscribe,
    getPearlMotionFrame,
    () => 0,
  );

  const frame = animate
    ? PEARL_MOTION_SEQUENCE[timelineFrame]
    : PEARL_MOTION_SEQUENCE[0];

  return (
    <Svg
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      width={size}
      height={size}
      viewBox="0 0 320 320"
    >
      <Path fill={color} d={PEARL_MOTION_PATHS[frame]} />
    </Svg>
  );
}
