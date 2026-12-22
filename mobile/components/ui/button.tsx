import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import type { LucideIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

const PressButton = Animated.createAnimatedComponent(Pressable);

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "quiet"
  | "destructive"
  | "ghost";

export type ButtonSize = "full" | "inline" | "sm";

export type ButtonProps = Omit<PressableProps, "children" | "style"> & {
  readonly label: string;
  readonly loading?: boolean;
  readonly loadingLabel?: string;
  readonly icon?: LucideIcon;
  /** primary = filled stadium; secondary = bordered; quiet = card fill; destructive = red; ghost = borderless. */
  readonly variant?: ButtonVariant;
  /** full = stadium CTA; inline = hug-content pill; sm = compact pill. */
  readonly size?: ButtonSize;
  readonly style?: StyleProp<ViewStyle>;
  readonly textColor?: string;
  readonly className?: string;
};

/** Pill button. Default is a full-width stadium CTA. */
export function Button({
  label,
  loading = false,
  loadingLabel,
  icon,
  variant = "primary",
  size = "full",
  disabled,
  onPressIn,
  onPressOut,
  style,
  textColor: textColorOverride,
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
  const destructiveColor = useCSSVariable("--color-destructive") as
    | string
    | undefined;
  const destructiveTextColor = useCSSVariable(
    "--color-destructive-foreground",
  ) as string | undefined;

  const isDisabled = disabled || loading;
  const secondary = variant === "secondary";
  const quiet = variant === "quiet";
  const destructive = variant === "destructive";
  const ghost = variant === "ghost";
  const inline = size === "inline";
  const small = size === "sm";
  const outlined = secondary;

  const backgroundColor = destructive
    ? destructiveColor
    : quiet
      ? cardColor
      : secondary || ghost
        ? "transparent"
        : buttonColor;

  const textColor = destructive
    ? (destructiveTextColor ?? buttonTextColor)
    : quiet || secondary || ghost
      ? foregroundColor
      : buttonTextColor;
  const resolvedTextColor = textColorOverride ?? textColor;

  const accessibleLabel = loading ? (loadingLabel ?? label) : label;
  const motion = useMotion();
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  return (
    <PressButton
      accessibilityRole="button"
      accessibilityLabel={accessibleLabel}
      hitSlop={small ? { top: 4, bottom: 4 } : undefined}
      onPressIn={(event) => {
        if (motion) scale.set(withTiming(0.98, { duration: 80 }));
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        scale.set(motion ? withTiming(1, { duration: 160 }) : 1);
        onPressOut?.(event);
      }}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      className={cn(
        "flex-row items-center justify-center gap-2 active:opacity-90",
        small
          ? "min-h-9 self-start rounded-full px-3.5"
          : inline
            ? quiet
              ? "min-h-11 self-start rounded-[10px] px-4"
              : "min-h-11 self-start rounded-full px-5"
            : "min-h-[54px] w-full rounded-full",
        className,
      )}
      disabled={isDisabled}
      style={[
        {
          backgroundColor,
          borderWidth: outlined ? StyleSheet.hairlineWidth : 0,
          borderColor: outlined ? borderColor : "transparent",
          ...(isDisabled && { opacity: 0.5 }),
        },
        pressStyle,
        style,
      ]}
      {...props}
    >
      {loading && icon ? (
        <ActivityIndicator size="small" color={resolvedTextColor} />
      ) : icon ? (
        <Icon as={icon} size={small ? 15 : 17} color={resolvedTextColor} />
      ) : null}
      <Text
        variant={small ? "secondary" : "label"}
        weight={quiet || ghost ? "medium" : "semibold"}
        style={{
          color: resolvedTextColor,
          flexShrink: 1,
          textAlign: "center",
        }}
      >
        {loading ? (loadingLabel ?? label) : label}
      </Text>
    </PressButton>
  );
}
