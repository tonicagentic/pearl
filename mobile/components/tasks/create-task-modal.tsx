import { useState } from "react";
import { TextInput, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { TaskDateField } from "@/components/tasks/task-date-field";
import { useCreateTaskForm } from "@/components/tasks/use-create-task-form";
import { AddComposer } from "@/components/ui/add-composer";
import { textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { type IssueDto } from "@/src/issues-client";

type CreateTaskModalProps = {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onCreated: (issue: IssueDto) => void;
  readonly projectId?: string | null;
  readonly goalId?: string | null;
};

/**
 * Single-view new task sheet: title, notes, dates → create.
 * Form state is remounted each time the sheet opens (no reset effect).
 */
export function CreateTaskModal(props: CreateTaskModalProps) {
  const [openCount, setOpenCount] = useState(0);
  const [prevOpen, setPrevOpen] = useState(props.open);
  if (props.open !== prevOpen) {
    setPrevOpen(props.open);
    if (props.open) setOpenCount((count) => count + 1);
  }
  return <CreateTaskModalForm key={openCount} {...props} />;
}

function CreateTaskModalForm({
  open,
  onClose,
  onCreated,
  projectId,
  goalId,
}: CreateTaskModalProps) {
  const form = useCreateTaskForm({
    extra: { projectId: projectId ?? undefined, goalId: goalId ?? undefined },
    onCreated,
  });
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  return (
    <AddComposer
      open={open}
      onClose={onClose}
      onSubmit={form.submit}
      canSubmit={form.canSubmit}
      busy={form.busy}
      sheetTitle="New task"
      submitLabel="Create task"
      leading="close"
      onLeadingPress={onClose}
      showTitleField
      title={form.title}
      onChangeTitle={form.setTitle}
      titlePlaceholder="What needs doing?"
      titleAccessibilityLabel="Task title"
      titleMaxLength={200}
      titleAutoFocus
      scrollable
      error={form.error}
    >
      <TextInput
        accessibilityLabel="Task notes"
        className={cn("min-h-24", textVariants({ variant: "body" }))}
        multiline
        onChangeText={form.setDescription}
        placeholder="Notes"
        placeholderTextColor={placeholderColor}
        textAlignVertical="top"
        value={form.description}
      />
      <View className="mt-6 flex-row gap-3">
        <TaskDateField
          label="Due"
          value={form.dueDate}
          onChange={form.setDueDate}
        />
        <TaskDateField
          label="Review"
          value={form.reviewDate}
          onChange={form.setReviewDate}
        />
      </View>
    </AddComposer>
  );
}
