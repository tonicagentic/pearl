import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { CheckIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text } from "@/components/ui/text";

export type PropertyOptionSheetItem<T extends string> = {
  readonly value: T;
  readonly label: string;
  readonly icon: ReactNode;
};

/**
 * Linear-style single-select sheet: title, close, icon rows, trailing check.
 */
export function PropertyOptionSheet<T extends string>({
  open,
  onClose,
  title,
  options,
  value,
  onSelect,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly options: readonly PropertyOptionSheetItem<T>[];
  readonly value: T;
  readonly onSelect: (next: T) => void;
}) {
  return (
    <PlatformSheet
      open={open}
      onClose={onClose}
      title={title}
      snapPoints={["half"]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            onPress={() => {
              onSelect(option.value);
              onClose();
            }}
            className="min-h-12 flex-row items-center gap-3 rounded-2xl px-3 py-2.5 active:bg-muted/60"
          >
            <View className="size-7 items-center justify-center">
              {option.icon}
            </View>
            <Text
              variant="body"
              weight={selected ? "medium" : "regular"}
              className="min-w-0 flex-1"
              numberOfLines={1}
            >
              {option.label}
            </Text>
            {selected ? (
              <Icon as={CheckIcon} className="size-4 text-foreground" />
            ) : (
              <View className="size-4" />
            )}
          </Pressable>
        );
      })}
    </PlatformSheet>
  );
}
