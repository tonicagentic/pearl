import { useCallback, useState } from "react";

import {
  createIssueRequest,
  type CreateIssueInput,
  type IssueDto,
} from "@/src/issues-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  createTempId,
  isRetryableMutationError,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";

type UseCreateTaskFormOptions = {
  readonly initialDueDate?: string | null;
  readonly initialReviewDate?: string | null;
  /** Extra create fields (project, goal, area) merged into the request. */
  readonly extra?: Omit<
    CreateIssueInput,
    "title" | "description" | "dueDate" | "reviewDate"
  >;
  readonly onCreated: (issue: IssueDto) => void;
};

/**
 * Shared create-task form state. Initial values come from `useState`
 * initializers, so reset by remounting the owner (`key`) — no effect needed.
 */
export function useCreateTaskForm({
  initialDueDate,
  initialReviewDate,
  extra,
  onCreated,
}: UseCreateTaskFormOptions) {
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState(initialDueDate ?? "");
  const [reviewDate, setReviewDate] = useState(initialReviewDate ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmedTitle = title.trim();
  const canSubmit = !busy && trimmedTitle.length > 0;

  const submit = useCallback(() => {
    if (busy || trimmedTitle.length === 0) return;
    setError(null);
    const input: CreateIssueInput = {
      ...extra,
      title: trimmedTitle,
      description: description.trim() || undefined,
      dueDate: dueDate.trim() || null,
      reviewDate: reviewDate.trim() || null,
    };

    const buildOptimisticIssue = (tempId: string): IssueDto => ({
      id: tempId,
      title: trimmedTitle,
      description: description.trim() || null,
      status: "open",
      state: "active",
      dueDate: dueDate.trim() || null,
      reviewDate: reviewDate.trim() || null,
      resolvedAt: null,
      createdAt: new Date().toISOString(),
      areaName: extra?.areaName ?? null,
      projectId: extra?.projectId ?? null,
      goalId: extra?.goalId ?? null,
    } as IssueDto);

    if (offline) {
      const tempId = createTempId();
      enqueueMutation({ kind: "task:create", tempId, payload: input });
      onCreated(buildOptimisticIssue(tempId));
      return;
    }

    setBusy(true);
    void createIssueRequest(input)
      .then(onCreated)
      .catch((cause) => {
        if (isRetryableMutationError(cause)) {
          const tempId = createTempId();
          enqueueMutation({ kind: "task:create", tempId, payload: input });
          onCreated(buildOptimisticIssue(tempId));
          return;
        }
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not create the task.",
        );
        setBusy(false);
      });
  }, [
    busy,
    description,
    dueDate,
    enqueueMutation,
    extra,
    offline,
    onCreated,
    reviewDate,
    trimmedTitle,
  ]);

  return {
    title,
    setTitle,
    description,
    setDescription,
    dueDate,
    setDueDate,
    reviewDate,
    setReviewDate,
    busy,
    error,
    canSubmit,
    submit,
  };
}
