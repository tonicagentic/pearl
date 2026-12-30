import { PEARL_SYMBOL } from "../brand/pearl-paths.ts";

const tau = 2 * Math.PI;

// The brand export is a single closed loop of absolute cubic Béziers.
// Sample it once in polar coordinates, so a spherical mesh and the fittings
// (which need a radius at an arbitrary angle) share exactly the same surface.
function sampleContour() {
  const [, , width, height] = PEARL_SYMBOL.viewBox.split(" ").map(Number);
  const points = PEARL_SYMBOL.d.match(/-?[\d.]+/g)!.map(Number);
  const samples = [];
  for (let i = 0; i + 7 < points.length; i += 6) {
    for (let step = 0; step < 48; step++) {
      const t = step / 48;
      const s = 1 - t;
      const cubic = (j: number) =>
        s ** 3 * points[j] + 3 * t * s * s * points[j + 2] +
        3 * s * t * t * points[j + 4] + t ** 3 * points[j + 6];
      const x = cubic(i) * 2 / width - 1;
      const y = 1 - cubic(i + 1) * 2 / height;
      samples.push({ angle: Math.atan2(y, x), radius: Math.hypot(x, y) });
    }
  }
  samples.sort((a, b) => a.angle - b.angle);
  const first = samples[0];
  const last = samples[samples.length - 1];
  return [{ ...last, angle: last.angle - tau }, ...samples, { ...first, angle: first.angle + tau }];
}

const outline = sampleContour();

function logoRadius(angle: number) {
  let low = 0;
  let high = outline.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (outline[mid].angle < angle) low = mid;
    else high = mid;
  }
  const a = outline[low];
  const b = outline[high];
  return a.radius + (b.radius - a.radius) * (angle - a.angle) / (b.angle - a.angle);
}

// Ease from a smooth face at r = 0 to the unmodified logo at r = 1.
function radius(theta: number, r = 1) {
  const angle = Math.atan2(Math.sin(theta), Math.cos(theta));
  return r * (1 + r * r * (logoRadius(angle) - 1));
}

// Invert the same profile to place details on the front hemisphere.
function front(x: number, y: number) {
  const angle = Math.atan2(y, x);
  const distance = Math.hypot(x, y);
  let low = 0;
  let high = 1;
  for (let i = 0; i < 14; i++) {
    const mid = (low + high) / 2;
    if (radius(angle, mid) < distance) low = mid;
    else high = mid;
  }
  return Math.sqrt(1 - high * high);
}

export const pearlShape = { radius, front };
export type PearlShape = typeof pearlShape;
