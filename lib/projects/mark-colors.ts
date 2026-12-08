import type { ProjectLabelColor } from "@/lib/db/schema";

/** Hex tint for project mark glyphs (same tokens as label chips). */
export const PROJECT_MARK_COLOR_HEX: Record<ProjectLabelColor, string> = {
  gray: "#8e8e93",
  red: "#ef4444",
  orange: "#f97316",
  yellow: "#eab308",
  green: "#22c55e",
  blue: "#3b82f6",
  purple: "#a855f7",
  pink: "#ec4899",
};

const FALLBACK_HEX = [
  "#3b82f6",
  "#22c55e",
  "#f97316",
  "#a855f7",
  "#ec4899",
  "#eab308",
  "#8e8e93",
  "#ef4444",
] as const;

export function hashProjectColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_HEX[hash % FALLBACK_HEX.length]!;
}
