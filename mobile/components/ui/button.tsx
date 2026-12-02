import {
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useCSSVariable } from "uniwind";

import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type ButtonProps = Omit<PressableProps, "children" | "style"> & {
  readonly label: string;
  readonly loading?: boolean;
  readonly loadingLabel?: string;
  /** primary = filled stadium; secondary = bordered; quiet = card fill. */
  readonly variant?: "primary" | "secondary" | "quiet";
  /** full = stadium CTA; inline = hug-content pill. */
  readonly size?: "full" | "inline";
  readonly style?: StyleProp<ViewStyle>;
  readonly className?: string;
};

/** Pill button. Default is a full-width stadium CTA. */
export function Button({
  label,
  loading = false,
  loadingLabel,
  variant = "primary",
  size = "full",
  disabled,
  style,
  className,
  ...props
}: ButtonProps) {
  const buttonColor = useCSSVariable("--color-primary") as string | undefined;
  const buttonTextColor = useCSSVariable("--color-primary-foreground") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const cardColor = useCSSVariable("--color-card") as string | undefined;
  const isDisabled = disabled || loading;
  const secondary = variant === "secondary";
  const quiet = variant === "quiet";
  const inline = size === "inline";
  const outlined = secondary;
  const textColor =
    quiet || secondary ? foregroundColor : buttonTextColor;

  const accessibleLabel = loading ? (loadingLabel ?? label) : label;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibleLabel}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      className={cn(
        "items-center justify-center active:opacity-90",
        inline
          ? quiet
            ? "min-h-11 self-start rounded-[10px] px-4"
            : "min-h-11 self-start rounded-full px-5"
          : "min-h-[54px] w-full rounded-full",
        className,
      )}
      disabled={isDisabled}
      style={[
        {
          backgroundColor: quiet
            ? cardColor
            : secondary
              ? "transparent"
              : buttonColor,
          borderWidth: outlined ? 1 : 0,
          borderColor: outlined ? borderColor : "transparent",
          opacity: isDisabled ? 0.45 : 1,
        },
        style,
      ]}
      {...props}
    >
      <Text
        variant="label"
        weight={quiet ? "regular" : "semibold"}
        style={{ color: textColor }}
      >
        {loading ? (loadingLabel ?? label) : label}
      </Text>
    </Pressable>
  );
}
