import { useEffect, useState } from "react";
import { TextInput, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { TaskDateField } from "@/components/tasks/task-date-field";
import { AddComposer } from "@/components/ui/add-composer";
import { textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import {
  createIssueRequest,
  type IssueDto,
} from "@/src/issues-client";

/** Single-view new task sheet: title, notes, dates → create. */
export function CreateTaskModal({
  open,
  onClose,
  onCreated,
  projectId,
  goalId,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onCreated: (issue: IssueDto) => void;
  readonly projectId?: string | null;
  readonly goalId?: string | null;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [reviewDate, setReviewDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setDescription("");
    setDueDate("");
    setReviewDate("");
    setError(null);
    setBusy(false);
  }, [open]);

  const create = () => {
    if (busy || title.trim().length === 0) return;
    setBusy(true);
    setError(null);
    void createIssueRequest({
      title: title.trim(),
      description: description.trim() || undefined,
      projectId: projectId ?? undefined,
      goalId: goalId ?? undefined,
      dueDate: dueDate.trim() || null,
      reviewDate: reviewDate.trim() || null,
    })
      .then(onCreated)
      .catch((cause) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not create the task.",
        );
        setBusy(false);
      });
  };

  return (
    <AddComposer
      open={open}
      onClose={onClose}
      onSubmit={create}
      canSubmit={title.trim().length > 0 && !busy}
      busy={busy}
      sheetTitle="New task"
      submitLabel="Create task"
      leading="close"
      onLeadingPress={onClose}
      showTitleField
      title={title}
      onChangeTitle={setTitle}
      titlePlaceholder="What needs doing?"
      titleAccessibilityLabel="Task title"
      titleMaxLength={200}
      titleAutoFocus
      scrollable
      error={error}
    >
      <TextInput
        accessibilityLabel="Task notes"
        className={cn("min-h-24", textVariants({ variant: "body" }))}
        multiline
        onChangeText={setDescription}
        placeholder="Notes"
        placeholderTextColor={placeholderColor}
        textAlignVertical="top"
        value={description}
      />
      <View className="mt-6 flex-row gap-3">
        <TaskDateField label="Due" value={dueDate} onChange={setDueDate} />
        <TaskDateField
          label="Review"
          value={reviewDate}
          onChange={setReviewDate}
        />
      </View>
    </AddComposer>
  );
}
