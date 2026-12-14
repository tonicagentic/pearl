import type { ComponentProps, ReactNode } from "react";
import { Modal, Platform, ScrollView, View } from "react-native";
import { BottomSheet, RNHostView } from "@expo/ui";
import { XIcon } from "@/components/ui/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { IconButton } from "@/components/ui/icon-button";
import { Text } from "@/components/ui/text";

type SheetSnapPoints = ComponentProps<typeof BottomSheet>["snapPoints"];

/**
 * Shared iOS `@expo/ui` BottomSheet / Android formSheet Modal scaffold.
 * Standardizes title header, close `IconButton`, background token, and bottom safe area.
 */
export function PlatformSheet({
  open,
  onClose,
  title,
  headerRight,
  headerBottom,
  snapPoints = ["half"],
  scrollable = true,
  children,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title?: string;
  readonly headerRight?: ReactNode;
  readonly headerBottom?: ReactNode;
  readonly snapPoints?: SheetSnapPoints;
  readonly scrollable?: boolean;
  readonly children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const content = scrollable ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12 }}
    >
      {children}
    </ScrollView>
  ) : (
    children
  );

  const body = (
    <View
      style={{
        backgroundColor,
        paddingBottom: Math.max(insets.bottom, 16),
      }}
      className={Platform.OS === "ios" ? undefined : "flex-1"}
    >
      {title || headerRight ? (
        <View className="mb-2 flex-row items-center justify-between gap-2 px-5 pt-2">
          <Text variant="title" className="min-w-0 flex-1" numberOfLines={1}>
            {title ?? ""}
          </Text>
          <View className="flex-row items-center gap-2">
            {headerRight}
            <IconButton
              icon={XIcon}
              iconSize={16}
              label="Close"
              onPress={onClose}
              shape="circle"
              size="sm"
              variant="muted"
            />
          </View>
        </View>
      ) : null}
      {headerBottom}
      {content}
    </View>
  );

  if (Platform.OS === "ios") {
    return (
      <BottomSheet
        isPresented={open}
        onDismiss={onClose}
        snapPoints={snapPoints}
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
