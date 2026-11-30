import { Pressable, View } from "react-native";
import type { LucideIcon } from "lucide-react-native";

import { resolveProjectMark } from "@/components/workspaces/project-icon-catalog";
import { PROJECT_MARK_COLOR_HEX } from "@/components/workspaces/project-mark-colors";
import type { ProjectLabelColor } from "@/src/projects-client";

/** @deprecated Prefer resolveProjectMark — kept for mention chips by name only. */
export function projectMarkFor(name: string): {
  readonly icon: LucideIcon;
  readonly color: string;
} {
  const mark = resolveProjectMark({ name });
  return { icon: mark.icon, color: mark.color };
}

/** Colored Lucide mark from persisted icon/color, or a name-hash fallback. */
export function ProjectMark({
  name,
  iconKey,
  color,
  size = "md",
  onPress,
}: {
  readonly name: string;
  readonly iconKey?: string | null;
  readonly color?: ProjectLabelColor | null;
  readonly size?: "sm" | "md" | "lg";
  readonly onPress?: () => void;
}) {
  const mark = resolveProjectMark({
    name,
    iconKey,
    colorHex: color ? PROJECT_MARK_COLOR_HEX[color] : null,
  });
  const Glyph = mark.icon;
  const box =
    size === "lg" ? "h-10 w-10" : size === "sm" ? "h-7 w-7" : "h-8 w-8";
  const iconSize = size === "lg" ? 20 : size === "sm" ? 14 : 16;

  const body = (
    <View
      className={`${box} items-center justify-center rounded-lg`}
      style={{ backgroundColor: `${mark.color}22` }}
    >
      <Glyph color={mark.color} size={iconSize} strokeWidth={2} />
    </View>
  );

  if (!onPress) return body;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Edit project icon"
      hitSlop={8}
      onPress={onPress}
      className="active:opacity-80"
    >
      {body}
    </Pressable>
  );
}
