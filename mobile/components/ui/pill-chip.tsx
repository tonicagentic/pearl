import { Pressable } from "react-native";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type PillChipProps = {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly accessibilityLabel?: string;
};

/** Single selectable pill (shared by HorizontalPillSubnav and scope chips). */
export function PillChip({
  label,
  selected,
  onPress,
  accessibilityLabel,
}: PillChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      onPress={onPress}
      className={cn(
        "shrink-0 rounded-full px-3 py-1.5",
        selected ? "border border-border/50 bg-muted" : "border border-transparent",
      )}
    >
      <Text
        variant="secondary"
        weight="medium"
        tone={selected ? "default" : "muted"}
      >
        {label}
      </Text>
    </Pressable>
  );
}
