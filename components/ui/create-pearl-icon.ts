import type { LucideIcon, LucideProps } from "lucide-react";
import { createElement, forwardRef } from "react";
import { opticalMaster, type PearlGlyph } from "@/lib/pearl-icons/optical";

// Pick the right drawing during SSR too. Tailwind still controls the actual
// dimensions; buttons without an explicit size style their SVGs at 16 px.
function opticalSize({ size, width, height, style, className }: LucideProps) {
  const inline = style?.width ?? style?.height;
  if (inline != null) return Number.parseFloat(String(inline));
  const match = className?.match(
    /(?:^|\s)(?:size|w|h)-(?:(\d+(?:\.\d+)?)|\[(\d+)px\])(?=\s|$)/,
  );
  if (match) return match[1] ? Number(match[1]) * 4 : Number(match[2]);
  return Number.parseFloat(String(width ?? height ?? size ?? 16));
}

export function createPearlIcon(glyph: PearlGlyph): LucideIcon {
  const Icon = forwardRef<SVGSVGElement, LucideProps>((props, ref) => {
    const {
      size = 16,
      color = "currentColor",
      strokeWidth,
      absoluteStrokeWidth,
      children,
      ...rest
    } = props;
    const master = opticalMaster(
      glyph,
      opticalSize(props),
      strokeWidth,
      absoluteStrokeWidth,
    );
    const labelled =
      children || rest.role || rest["aria-label"] || rest["aria-labelledby"];

    return createElement(
      "svg",
      {
        ref,
        xmlns: "http://www.w3.org/2000/svg",
        width: size,
        height: size,
        viewBox: master.viewBox,
        fill: "none",
        stroke: color,
        strokeWidth: master.weight,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": labelled ? undefined : true,
        ...rest,
      },
      master.stroke && createElement("path", { d: master.stroke }),
      master.fill &&
        createElement("path", { d: master.fill, fill: color, stroke: "none" }),
      children,
    );
  });
  Icon.displayName = `Pearl / ${glyph.name}`;
  return Icon;
}
