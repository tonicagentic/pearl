import { forwardRef } from "react";
import {
  Platform,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SearchIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { TEXT_METRICS, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type TextFieldSize = "default" | "compact";
export type TextFieldVariant = "filled" | "plain";

export type TextFieldProps = TextInputProps & {
  readonly size?: TextFieldSize;
  /** `plain` is for settings rows: no pill fill or border. */
  readonly variant?: TextFieldVariant;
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

/** Themed text field for auth and form surfaces. */
export const TextField = forwardRef<TextInputInstance, TextFieldProps>(
  function TextField(
    {
      style,
      placeholderTextColor,
      className,
      size = "default",
      variant = "filled",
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
    const fillColor = useCSSVariable("--color-muted") as string | undefined;
    const plain = variant === "plain";
    const metrics = plain ? FIELD.plain : FIELD[size];
    const padY = (metrics.height - metrics.line) / 2;

    return (
      <TextInput
        ref={ref}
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
        textAlignVertical="center"
        style={[
          {
            height: metrics.height,
            paddingHorizontal: metrics.padX,
            paddingTop: padY,
            paddingBottom: padY,
            borderRadius: metrics.radius,
            borderWidth: plain ? 0 : 1,
            fontSize: metrics.font,
            lineHeight: metrics.line,
            color: foregroundColor,
            borderColor: plain ? "transparent" : borderColor,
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
