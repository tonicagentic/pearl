import type { ReactNode } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { BottomSheet, RNHostView } from "@expo/ui";
import { CheckIcon, XIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";

export type PropertyOptionSheetItem<T extends string> = {
  readonly value: T;
  readonly label: string;
  readonly icon: ReactNode;
};

/**
 * Linear-style single-select sheet: title, close, icon rows, trailing check.
 * Presentation matches ProjectIconSheet (iOS BottomSheet / Android Modal).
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
  const insets = useSafeAreaInsets();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const body = (
    <View
      style={{
        backgroundColor,
        paddingBottom: Math.max(insets.bottom, 16),
      }}
    >
      <View className="mb-2 flex-row items-center justify-between px-5 pt-2">
        <Text variant="title">{title}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          onPress={onClose}
          className="size-9 items-center justify-center rounded-full bg-muted active:opacity-80"
        >
          <Icon as={XIcon} className="size-4 text-foreground" />
        </Pressable>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8 }}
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
      </ScrollView>
    </View>
  );

  if (Platform.OS === "ios") {
    return (
      <BottomSheet
        isPresented={open}
        onDismiss={onClose}
        snapPoints={["half"]}
        containerColor={backgroundColor}
        contentPadding={{ top: 4, left: 0, right: 0, bottom: 0 }}
      >
        <RNHostView>{body}</RNHostView>
      </BottomSheet>
    );
  }

  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="formSheet"
      onRequestClose={onClose}
    >
      {body}
    </Modal>
  );
}
