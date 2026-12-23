import { Pressable } from "react-native";
import { useCSSVariable } from "uniwind";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type PillChipVariant = "muted" | "settings";
export type PillChipSize = "default" | "large";

export type PillChipProps = {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly accessibilityLabel?: string;
  readonly size?: PillChipSize;
  /**
   * `muted` — soft selected wash (hub filters).
   * `settings` — inverted selected pill (SettingsPicker).
   */
  readonly variant?: PillChipVariant;
};

/** Single selectable pill (shared by HorizontalPillSubnav and SettingsPicker). */
export function PillChip({
  label,
  selected,
  onPress,
  accessibilityLabel,
  size = "default",
  variant = "muted",
}: PillChipProps) {
  const primaryForeground = useCSSVariable("--color-primary-foreground") as
    | string
    | undefined;
  const settingsSelected = variant === "settings" && selected;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      onPress={onPress}
      className={cn(
        "shrink-0 rounded-full px-3 py-1.5",
        variant === "settings"
          ? selected
            ? "border border-foreground bg-foreground"
            : "border border-border"
          : selected
            ? "border border-border/50 bg-muted"
            : "border border-transparent",
      )}
    >
      <Text
        variant={size === "large" ? "detail" : "secondary"}
        weight={variant === "muted" ? "medium" : undefined}
        tone={
          settingsSelected
            ? "default"
            : selected
              ? "default"
              : "muted"
        }
        style={
          settingsSelected && primaryForeground
            ? { color: primaryForeground }
            : undefined
        }
      >
        {label}
      </Text>
    </Pressable>
  );
}
