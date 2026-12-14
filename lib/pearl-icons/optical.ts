type Master = {
  readonly stroke?: string;
  readonly weight?: number;
  readonly fill?: string;
};

export type PearlGlyph = {
  readonly name: string;
  readonly 16: Master;
  readonly 24: Master;
};

/** The compact drawing has fewer details and proportionally heavier strokes. */
export function opticalMaster(
  glyph: PearlGlyph,
  size: number,
  strokeWidth?: number | string,
  absoluteStrokeWidth = false,
) {
  const grid = size > 0 && size <= 18 ? 16 : 24;
  const master = glyph[grid];
  // Existing callers express overrides on a 24-unit grid, or in rendered pixels.
  const units = absoluteStrokeWidth && size > 0 ? size : 24;
  const weight = strokeWidth === undefined
    ? master.weight
    : Number.isFinite(Number(strokeWidth))
      ? (Number(strokeWidth) * grid) / units
      : strokeWidth;

  return {
    viewBox: `0 0 ${grid} ${grid}`,
    stroke: master.stroke,
    fill: master.fill,
    weight,
  };
}
