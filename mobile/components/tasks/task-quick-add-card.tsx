import { useCallback, useEffect, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { CheckIcon, XIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TaskDateField } from "@/components/tasks/task-date-field";
import { useCreateTaskForm } from "@/components/tasks/use-create-task-form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { type IssueDto } from "@/src/issues-client";
import {
  usePearlCardBackground,
  usePearlForeground,
  usePearlMutedForeground,
  usePearlPrimary,
  usePearlPrimaryForeground,
} from "@/src/navigation-theme";
import {
  createDefaultsForBucket,
  type TaskSmartBucket,
} from "@/src/task-smart-lists";

type TaskQuickAddCardProps = {
  readonly open: boolean;
  readonly bucket: TaskSmartBucket;
  readonly onClose: () => void;
  readonly onCreated: (issue: IssueDto) => void;
  /** When set, overrides the bucket default area (e.g. Finances). */
  readonly areaName?: string;
};

/**
 * Inline quick-add (same window as the list). Modal / SwiftUI BottomSheet
 * both failed to focus TextInput on device — stay in the RN tree instead.
 * The form mounts only while open (and per bucket), so state resets by
 * remount rather than by an effect.
 */
export function TaskQuickAddCard(props: TaskQuickAddCardProps) {
  if (!props.open) return null;
  return <TaskQuickAddForm key={props.bucket} {...props} />;
}

function TaskQuickAddForm({
  bucket,
  onClose,
  onCreated,
  areaName,
}: TaskQuickAddCardProps) {
  const insets = useSafeAreaInsets();
  const defaults = createDefaultsForBucket(bucket);
  const [mounted, setMounted] = useState(false);

  const mutedColor = usePearlMutedForeground();
  const foregroundColor = usePearlForeground();
  const cardBg = usePearlCardBackground();
  const primaryColor = usePearlPrimary();
  const primaryFg = usePearlPrimaryForeground();

  const handleCreated = useCallback(
    (created: IssueDto) => {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
      Keyboard.dismiss();
      onCreated(created);
      onClose();
    },
    [onClose, onCreated],
  );

  const form = useCreateTaskForm({
    initialDueDate: defaults.dueDate,
    initialReviewDate: defaults.reviewDate,
    extra: { areaName: areaName?.trim() || defaults.areaName },
    onCreated: handleCreated,
  });

  // Mount TextInput on the next frame so autofocus runs after layout.
  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const dismiss = useCallback(() => {
    Keyboard.dismiss();
    onClose();
  }, [onClose]);

  const canSave = form.canSubmit;
  const bottomInset = Math.max(insets.bottom, 8);

  return (
    <View style={styles.overlay} pointerEvents="box-none">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        style={styles.dimmer}
        onPress={dismiss}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={0}
        style={styles.keyboardHost}
        pointerEvents="box-none"
      >
        <View
          style={[
            styles.card,
            {
              backgroundColor: cardBg,
              marginBottom: bottomInset,
            },
          ]}
        >
          <View style={styles.headerRow}>
            <Text variant="label" weight="semibold">
              New To-Do
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              hitSlop={8}
              style={styles.iconBtn}
              onPress={dismiss}
            >
              <Icon as={XIcon} className="size-5 text-muted-foreground" />
            </Pressable>
          </View>

          {mounted ? (
            <TextInput
              value={form.title}
              onChangeText={form.setTitle}
              placeholder="What needs doing?"
              placeholderTextColor={mutedColor}
              returnKeyType="next"
              blurOnSubmit={false}
              editable={!form.busy}
              autoFocus
              showSoftInputOnFocus
              style={[
                styles.titleInput,
                { color: foregroundColor },
              ]}
            />
          ) : (
            <View style={styles.titleInput} />
          )}

          <TextInput
            value={form.description}
            onChangeText={form.setDescription}
            placeholder="Notes"
            placeholderTextColor={mutedColor}
            multiline
            editable={!form.busy}
            style={[styles.notesInput, { color: mutedColor }]}
          />

          <View style={styles.dates}>
            <TaskDateField label="Due" value={form.dueDate} onChange={form.setDueDate} />
            <TaskDateField
              label="Review"
              value={form.reviewDate}
              onChange={form.setReviewDate}
            />
          </View>

          {form.error ? (
            <Text variant="caption" tone="destructive" className="mt-2">
              {form.error}
            </Text>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add task"
            disabled={!canSave}
            style={[
              styles.saveBtn,
              {
                backgroundColor: primaryColor,
                opacity: canSave ? 1 : 0.4,
              },
            ]}
            onPress={form.submit}
          >
            <Icon as={CheckIcon} size={18} color={primaryFg} />
            <Text
              variant="label"
              weight="semibold"
              style={{ color: primaryFg }}
            >
              Add task
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 40,
    justifyContent: "flex-end",
  },
  dimmer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  keyboardHost: {
    width: "100%",
  },
  card: {
    marginHorizontal: 12,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(127,127,127,0.35)",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(120,120,128,0.12)",
  },
  titleInput: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "600",
    paddingVertical: 8,
    minHeight: 40,
  },
  notesInput: {
    fontSize: 16,
    lineHeight: 22,
    paddingVertical: 4,
    minHeight: 44,
    maxHeight: 100,
  },
  dates: {
    marginTop: 10,
    flexDirection: "row",
    gap: 8,
  },
  saveBtn: {
    marginTop: 14,
    minHeight: 48,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
});
