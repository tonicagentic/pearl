import type { ProjectLabelColor } from "@/src/projects-client";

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

export const PROJECT_MARK_COLOR_OPTIONS: readonly {
  readonly value: ProjectLabelColor;
  readonly label: string;
}[] = [
  { value: "gray", label: "Gray" },
  { value: "red", label: "Red" },
  { value: "orange", label: "Orange" },
  { value: "yellow", label: "Yellow" },
  { value: "green", label: "Green" },
  { value: "blue", label: "Blue" },
  { value: "purple", label: "Purple" },
  { value: "pink", label: "Pink" },
];
