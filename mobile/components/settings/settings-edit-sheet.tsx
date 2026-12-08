import type { ReactNode } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { BottomSheet, RNHostView } from "@expo/ui";
import { XIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { usePearlScreenBackground } from "@/src/navigation-theme";

/**
 * Form sheet for editing a settings value. iOS uses the system BottomSheet;
 * Android uses a formSheet Modal — same shell as PropertyOptionSheet.
 */
export function SettingsEditSheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const backgroundColor = usePearlScreenBackground();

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
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: 12,
          gap: 12,
        }}
      >
        {children}
        {footer}
      </ScrollView>
    </View>
  );

  if (Platform.OS === "ios") {
    return (
      <BottomSheet
        isPresented={open}
        onDismiss={onClose}
        snapPoints={["half", "full"]}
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
