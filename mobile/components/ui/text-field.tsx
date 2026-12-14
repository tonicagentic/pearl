import { forwardRef } from "react";
import {
  Platform,
  TextInput,
  View,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { SearchIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { Text, TEXT_METRICS, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type TextFieldSize = "default" | "compact";
export type TextFieldVariant = "filled" | "plain";

export type TextFieldProps = TextInputProps & {
  readonly size?: TextFieldSize;
  /** `plain` is for settings rows: no pill fill or border. */
  readonly variant?: TextFieldVariant;
  /** Optional field label rendered above the input. */
  readonly label?: string;
  /** Optional error copy; highlights the border in destructive color. */
  readonly error?: string | null;
  /** Optional muted helper text below the input. */
  readonly helperText?: string;
  readonly containerClassName?: string;
};

const FIELD = {
  default: {
    height: 52,
    padX: 16,
    radius: 16,
    font: TEXT_METRICS.label.fontSize,
    line: 22,
  },
  compact: {
    height: 40,
    padX: 12,
    radius: 12,
    font: TEXT_METRICS.body.fontSize,
    line: 20,
  },
  plain: {
    height: 36,
    padX: 0,
    radius: 0,
    font: TEXT_METRICS.label.fontSize,
    line: 22,
  },
} as const;

/** Themed text field (single-line or multiline) for auth, forms, and sheets. */
export const TextField = forwardRef<TextInputInstance, TextFieldProps>(
  function TextField(
    {
      style,
      placeholderTextColor,
      className,
      size = "default",
      variant = "filled",
      label,
      error,
      helperText,
      containerClassName,
      multiline,
      ...props
    },
    ref,
  ) {
    const foregroundColor = useCSSVariable("--color-foreground") as
      | string
      | undefined;
    const hintColor = useCSSVariable("--color-muted-foreground") as
      | string
      | undefined;
    const borderColor = useCSSVariable("--color-border") as string | undefined;
    const destructiveColor = useCSSVariable("--color-destructive") as
      | string
      | undefined;
    const fillColor = useCSSVariable("--color-muted") as string | undefined;
    const plain = variant === "plain";
    const metrics = plain ? FIELD.plain : FIELD[size];
    const padY = multiline ? 12 : (metrics.height - metrics.line) / 2;
    const resolvedBorder = plain
      ? "transparent"
      : error
        ? destructiveColor
        : borderColor;

    const input = (
      <TextInput
        ref={ref}
        multiline={multiline}
        className={cn(
          textVariants({
            variant: !plain && size === "compact" ? "body" : "label",
            weight: "regular",
            includeSize: false,
          }),
          className,
        )}
        placeholderTextColor={placeholderTextColor ?? hintColor ?? undefined}
        underlineColorAndroid="transparent"
        textAlignVertical={multiline ? "top" : "center"}
        style={[
          {
            ...(multiline
              ? { minHeight: plain ? 64 : 96 }
              : { height: metrics.height }),
            paddingHorizontal: metrics.padX,
            paddingTop: padY,
            paddingBottom: padY,
            borderRadius: metrics.radius,
            borderWidth: plain ? 0 : 1,
            fontSize: metrics.font,
            lineHeight: metrics.line,
            color: foregroundColor,
            borderColor: resolvedBorder,
            backgroundColor: plain ? "transparent" : fillColor,
            ...(Platform.OS === "android"
              ? { includeFontPadding: false }
              : null),
          },
          style,
        ]}
        {...props}
      />
    );

    if (!label && !error && !helperText && !containerClassName) {
      return input;
    }

    return (
      <View className={cn("gap-1.5", containerClassName)}>
        {label ? (
          <Text variant="caption" tone="muted" weight="medium" className="px-0.5">
            {label}
          </Text>
        ) : null}
        {input}
        {error ? (
          <Text variant="caption" tone="destructive" className="px-0.5">
            {error}
          </Text>
        ) : helperText ? (
          <Text variant="caption" tone="muted" className="px-0.5">
            {helperText}
          </Text>
        ) : null}
      </View>
    );
  },
);

export type SearchFieldProps = Omit<TextInputProps, "style"> & {
  readonly containerClassName?: string;
  readonly containerStyle?: StyleProp<ViewStyle>;
};

/** Compact search field with leading magnifying-glass. */
export function SearchField({
  containerClassName,
  containerStyle,
  placeholderTextColor,
  className,
  ...props
}: SearchFieldProps) {
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const hintColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const mutedBg = useCSSVariable("--color-muted") as string | undefined;
  const metrics = FIELD.compact;
  const padY = (metrics.height - metrics.line) / 2;

  return (
    <View
      className={cn(
        "flex-row items-center gap-2 rounded-2xl px-3.5",
        containerClassName,
      )}
      style={[
        {
          height: metrics.height,
          backgroundColor: mutedBg,
          opacity: 0.9,
        },
        containerStyle,
      ]}
    >
      <Icon as={SearchIcon} className="size-4 text-muted-foreground" />
      <TextInput
        className={cn(
          textVariants({
            variant: "body",
            weight: "regular",
            includeSize: false,
          }),
          "min-h-0 flex-1 py-0",
          className,
        )}
        placeholderTextColor={placeholderTextColor ?? hintColor ?? undefined}
        underlineColorAndroid="transparent"
        textAlignVertical="center"
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        style={{
          flex: 1,
          paddingTop: padY,
          paddingBottom: padY,
          fontSize: metrics.font,
          lineHeight: metrics.line,
          color: foregroundColor,
          ...(Platform.OS === "android"
            ? { includeFontPadding: false }
            : null),
        }}
        {...props}
      />
    </View>
  );
}
