import { Pressable, View } from "react-native";

import { resolveProjectMark } from "@/components/projects/project-icon-catalog";
import { PROJECT_MARK_COLOR_HEX } from "@/components/projects/project-mark-colors";
import { Text } from "@/components/ui/text";
import type { ProjectLabelColor } from "@/src/projects-client";

const CHROME =
  "h-8 max-w-[13rem] flex-row items-center gap-2 rounded-full border border-border bg-muted/50 px-2.5";

/** Compact project identity for the centered navigation-title menu. */
export function ProjectTitleLabel({
  name,
  iconKey,
  color,
  onPress,
}: {
  readonly name: string;
  readonly iconKey?: string | null;
  readonly color?: ProjectLabelColor | null;
  readonly onPress?: () => void;
}) {
  const label = name.trim() || "Project";
  const mark = resolveProjectMark({
    name: label,
    iconKey,
    colorHex: color ? PROJECT_MARK_COLOR_HEX[color] : null,
  });
  const Glyph = mark.icon;
  const body = (
    <>
      <Glyph color={mark.color} size={18} strokeWidth={2} />
      <Text
        variant="detail"
        weight="semibold"
        numberOfLines={1}
        className="shrink"
      >
        {label}
      </Text>
    </>
  );

  if (!onPress) return <View className={CHROME}>{body}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} actions`}
      hitSlop={6}
      onPress={onPress}
      className={`${CHROME} active:opacity-80`}
    >
      {body}
    </Pressable>
  );
}
