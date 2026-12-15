import { useCallback, useState } from "react";
import { LayoutAnimation, Platform, UIManager } from "react-native";
import { useQueryClient } from "@tanstack/react-query";

import type { IssueDto } from "@/src/issues-client";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import { cacheTask, deleteTask as removeTask, resolveTask } from "@/src/offline/workspace-cache";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

function animateList() {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

/** Shared mutate helpers for Tasks home + smart-list screens. */
export function useTasksActions() {
  const queryClient = useQueryClient();
  const { enqueueMutation } = useOfflineSyncStatus();
  const [actionError, setActionError] = useState<string | null>(null);
  const patchIssue = useCallback((task: IssueDto) => {
    animateList();
    cacheTask(queryClient, task.id, task);
  }, [queryClient]);
  const prependIssue = patchIssue;
  const setResolved = useCallback((issue: IssueDto, resolved: boolean) => {
    animateList();
    resolveTask(queryClient, enqueueMutation, issue, resolved);
  }, [enqueueMutation, queryClient]);
  const deleteTask = useCallback((issue: IssueDto) => {
    animateList();
    removeTask(queryClient, enqueueMutation, issue.id);
  }, [enqueueMutation, queryClient]);

  return {
    busyId: null,
    actionError,
    setActionError,
    patchIssue,
    prependIssue,
    setResolved,
    deleteTask,
  };
}
