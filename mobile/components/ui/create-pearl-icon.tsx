import type { LucideIcon, LucideProps } from "lucide-react-native";
import { forwardRef, type Ref } from "react";
import { Platform } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";
import { opticalMaster, type PearlGlyph } from "@/lib/pearl-icons/optical";

function PearlSvg({
  glyph,
  size = 24,
  width,
  height,
  color = "currentColor",
  strokeWidth,
  absoluteStrokeWidth,
  nonScalingStroke,
  className,
  children,
  ...props
}: LucideProps & { glyph: PearlGlyph; ref?: Ref<Svg> }) {
  const master = opticalMaster(
    glyph,
    Number(width ?? height ?? size),
    strokeWidth,
    nonScalingStroke ?? absoluteStrokeWidth,
  );

  return (
    <Svg
      width={width ?? size}
      height={height ?? size}
      viewBox={master.viewBox}
      color={color}
      fill="none"
      stroke="currentColor"
      strokeWidth={master.weight}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={Platform.OS === "web" ? className : undefined}
      {...props}
    >
      {master.stroke && <Path d={master.stroke} />}
      {master.fill && <Path d={master.fill} fill="currentColor" stroke="none" />}
      {children}
    </Svg>
  );
}

// Direct uses need the same class-to-prop mapping as the shared Icon wrapper.
const StyledPearlSvg = withUniwind(PearlSvg, {
  size: { fromClassName: "className", styleProperty: "width" },
  color: { fromClassName: "className", styleProperty: "color" },
  style: { fromClassName: "className" },
});

export function createPearlIcon(glyph: PearlGlyph): LucideIcon {
  const Icon = forwardRef<Svg, LucideProps>((props, ref) => {
    const Component = props.className && Platform.OS !== "web" ? StyledPearlSvg : PearlSvg;
    return <Component {...props} glyph={glyph} ref={ref} />;
  });
  Icon.displayName = `Pearl / ${glyph.name}`;
  return Icon;
}
