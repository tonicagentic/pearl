import { useCallback, useEffect, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  TextInput,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { CheckIcon, XIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TaskDateField } from "@/components/tasks/task-date-field";
import { useCreateTaskForm } from "@/components/tasks/use-create-task-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IconButton } from "@/components/ui/icon-button";
import { Text } from "@/components/ui/text";
import { type IssueDto } from "@/src/issues-client";
import { usePearlMutedForeground } from "@/src/navigation-theme";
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
    <View className="absolute inset-0 z-40 justify-end" pointerEvents="box-none">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        className="absolute inset-0 bg-scrim"
        onPress={dismiss}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={0}
        className="w-full"
        pointerEvents="box-none"
      >
        <Card
          className="mx-3 rounded-2xl px-4 pb-3.5 pt-3"
          style={{ marginBottom: bottomInset }}
        >
          <View className="mb-2 flex-row items-center justify-between">
            <Text variant="label" weight="semibold">
              New To-Do
            </Text>
            <IconButton
              label="Cancel"
              icon={XIcon}
              iconSize={20}
              iconClassName="text-muted-foreground"
              variant="muted"
              shape="circle"
              size="sm"
              hitSlop={8}
              onPress={dismiss}
            />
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
              className="min-h-10 py-2 text-[22px] font-semibold leading-7 text-foreground"
            />
          ) : (
            <View className="min-h-10 py-2" />
          )}

          <TextInput
            value={form.description}
            onChangeText={form.setDescription}
            placeholder="Notes"
            placeholderTextColor={mutedColor}
            multiline
            editable={!form.busy}
            className="max-h-[100px] min-h-11 py-1 text-[16px] leading-[22px] text-muted-foreground"
          />

          <View className="mt-2.5 flex-row gap-2">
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

          <Button
            label="Add task"
            accessibilityLabel="Add task"
            icon={CheckIcon}
            disabled={!canSave}
            onPress={form.submit}
            className="mt-3.5 min-h-12"
          />
        </Card>
      </KeyboardAvoidingView>
    </View>
  );
}
