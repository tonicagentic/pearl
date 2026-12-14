import type { LucideIcon, LucideProps } from "lucide-react-native";
import { forwardRef, type Ref } from "react";
import Svg, { Path } from "react-native-svg";
import type { RuneIconComponent } from "runeicons-react-native";
import { withUniwind } from "uniwind";

// Most callers use <Icon as={...}>, which already resolves size and color.
// Direct usage (e.g. <CheckIcon className="..."/>) needs the same mapping.
function Outline({
  glyph: Glyph,
  className: _className,
  size = 24,
  color,
  strokeWidth = 2,
  absoluteStrokeWidth,
  nonScalingStroke,
  ...props
}: LucideProps & { glyph: RuneIconComponent; ref?: Ref<Svg> }) {
  const weight = (nonScalingStroke ?? absoluteStrokeWidth)
    ? (Number(strokeWidth) * 24) / (Number(size) || 24)
    : strokeWidth;

  return (
    <Glyph
      {...props}
      size={size}
      color={typeof color === "string" ? color : undefined}
      strokeWidth={weight}
    />
  );
}

const StyledOutline = withUniwind(Outline, {
  size: { fromClassName: "className", styleProperty: "width" },
  color: { fromClassName: "className", styleProperty: "color" },
  style: { fromClassName: "className" },
});

export function outline(glyph: RuneIconComponent): LucideIcon {
  const Icon = forwardRef<Svg, LucideProps>((props, ref) => {
    const Component = props.className ? StyledOutline : Outline;
    return <Component {...props} glyph={glyph} ref={ref} />;
  });
  Icon.displayName = glyph.name;
  return Icon;
}

// Supplemental monochrome paths share Rune's 24-unit grid and stroke contract.
export function pathIcon(d: string): LucideIcon {
  return outline(function PathIcon({
    size = 24,
    color = "currentColor",
    strokeWidth = 2,
    ...props
  }) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" color={color} {...props}>
        <Path
          d={d}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  });
}
