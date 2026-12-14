import { Modal, Platform, Pressable, ScrollView, View } from "react-native";
import { BottomSheet, RNHostView } from "@expo/ui";
import { ClockIcon } from "@/components/ui/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import {
  formatScheduleSummary,
  triggerKindLabel,
} from "../../../lib/automations/schedule";
import type { PearlAutomationTriggerKind } from "../../../lib/automations/types";
import { TRIGGER_KINDS } from "../../../lib/automations/types";
import { deviceTimeZone } from "@/src/automations-client";
import { usePearlScreenBackground } from "@/src/navigation-theme";

/** Trigger list. iOS uses a native sheet; Android uses a form sheet. */
export function TriggerPickerModal({
  open,
  onClose,
  onSelect,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onSelect: (kind: PearlAutomationTriggerKind) => void;
}) {
  const insets = useSafeAreaInsets();
  const backgroundColor = usePearlScreenBackground();
  const timezone = deviceTimeZone();
  const now = new Date();

  const body = (
    <View
      style={{
        backgroundColor,
        paddingBottom: Math.max(insets.bottom, 16),
      }}
    >
      <Text variant="title" className="px-5 pt-1 pb-3">
        General
      </Text>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8 }}
      >
        {TRIGGER_KINDS.map((kind) => (
          <Pressable
            key={kind}
            accessibilityRole="button"
            accessibilityLabel={triggerKindLabel(kind)}
            className="mb-1 flex-row items-start gap-3 rounded-2xl px-3 py-3 active:bg-muted/60"
            onPress={() => {
              onSelect(kind);
              onClose();
            }}
          >
            <View className="mt-0.5 size-9 items-center justify-center rounded-full bg-muted">
              <Icon as={ClockIcon} className="size-4 text-muted-foreground" />
            </View>
            <View className="min-w-0 flex-1">
              <Text variant="body" className="font-semibold">
                {triggerKindLabel(kind)}
              </Text>
              <Text variant="secondary" className="mt-0.5">
                {formatScheduleSummary(kind, {}, timezone, now)}
              </Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );

  if (Platform.OS === "ios") {
    return (
      <BottomSheet
        isPresented={open}
        onDismiss={onClose}
        snapPoints={[{ fraction: 0.72 }]}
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
