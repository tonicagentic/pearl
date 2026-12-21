import Svg, { Path } from "react-native-svg";

import { PEARL_SYMBOL } from "@/lib/brand/pearl-paths";

/** Pearl's public symbol mark. */
export function PearlIcon({
  size = 24,
  color = "currentColor",
}: {
  readonly size?: number;
  readonly color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox={PEARL_SYMBOL.viewBox}>
      <Path fill={color} d={PEARL_SYMBOL.d} />
    </Svg>
  );
}