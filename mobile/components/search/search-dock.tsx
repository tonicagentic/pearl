import { useEffect, useRef } from "react";
import { Platform, Pressable, TextInput, View } from "react-native";
import { SearchIcon, XIcon } from "@/components/ui/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { TEXT_METRICS, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { KeyboardStickyView } from "@/src/keyboard-controller";
import { usePearlForeground } from "@/src/navigation-theme";

type SearchDockProps = {
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  /** Dismisses the whole search surface (not just clear). */
  readonly onDismiss: () => void;
  readonly placeholder?: string;
  readonly autoFocus?: boolean;
  readonly accessibilityLabel?: string;
};

/**
 * ChatGPT-style bottom search: rounded pill + circular X, sticky above the
 * keyboard. Shared by chat search overlay and Settings in-list filter.
 */
export function SearchDock({
  value,
  onChangeText,
  onDismiss,
  placeholder = "Search",
  autoFocus = true,
  accessibilityLabel = "Search",
}: SearchDockProps) {
  const inputRef = useRef<{ focus: () => void } | null>(null);
  const insets = useSafeAreaInsets();
  const foregroundColor = usePearlForeground();
  const mutedForeground = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  useEffect(() => {
    if (!autoFocus) return;
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
    return () => clearTimeout(timer);
  }, [autoFocus]);

  return (
    <KeyboardStickyView
      offset={{ closed: 0, opened: 0 }}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: Math.max(insets.bottom, 12),
      }}
    >
      <View className="flex-row items-center gap-2.5">
        <View className="h-12 flex-1 flex-row items-center gap-2 rounded-full bg-muted px-3.5">
          <Icon as={SearchIcon} className="size-4 text-muted-foreground" />
          <TextInput
            ref={inputRef as never}
            accessibilityLabel={accessibilityLabel}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus={autoFocus}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={mutedForeground}
            returnKeyType="search"
            textAlignVertical="center"
            underlineColorAndroid="transparent"
            className={cn(
              textVariants({
                variant: "label",
                weight: "regular",
                includeSize: false,
              }),
              "min-h-0 flex-1 py-0",
            )}
            style={{
              fontSize: TEXT_METRICS.label.fontSize,
              color: foregroundColor,
              ...(Platform.OS === "android"
                ? { includeFontPadding: false }
                : null),
            }}
            value={value}
            clearButtonMode="never"
          />
          {value.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              onPress={() => onChangeText("")}
              className="size-5 items-center justify-center rounded-full bg-muted-foreground/55"
            >
              <Icon as={XIcon} className="size-3 text-background" />
            </Pressable>
          ) : null}
        </View>
        <IconButton
          label="Close search"
          icon={XIcon}
          iconSize={20}
          variant="muted"
          shape="circle"
          hitSlop={8}
          onPress={onDismiss}
          className="size-12 bg-muted"
        />
      </View>
    </KeyboardStickyView>
  );
}
