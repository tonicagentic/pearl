import { useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { setIssueResolvedRequest, type IssueDto, type IssuesPayload } from "@/src/issues-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  isRetryableMutationError,
  isTempId,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import { hasStore } from "@/src/offline/store";
import { resolveTask } from "@/src/offline/workspace-cache";
import { queryKeys } from "@/src/query-client";

type Resolution = { task: IssueDto; queued: boolean };

/** Serialize completion and reopen per task; other rows remain interactive. */
export function useWorkspaceTaskResolution(
  patch: (task: IssueDto) => void,
  onError: (message: string | null) => void,
) {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const pending = useRef(new Map<string, Promise<Resolution>>());

  return useCallback((task: IssueDto, resolved: boolean) => {
    const { id } = task;
    onError(null);
    if (hasStore()) {
      resolveTask(client, enqueueMutation, task, resolved);
      return;
    }
    const optimistic: IssueDto = {
      ...task,
      status: resolved ? "resolved" : "open",
      state: resolved ? "resolved" : "active",
      resolvedAt: resolved ? new Date().toISOString() : null,
    };
    patch(optimistic);
    const previous = pending.current.get(id) ?? Promise.resolve({ task, queued: false });
    const write: Promise<Resolution> = previous.then(async (committed) => {
      if (!offline && !isTempId(id) && !committed.queued) {
        try {
          return { task: await setIssueResolvedRequest(id, resolved), queued: false };
        } catch (cause) {
          if (!isRetryableMutationError(cause)) {
            if (pending.current.get(id) === write) onError("Couldn’t update the task.");
            return committed;
          }
        }
      }
      // The outbox coalesces repeated toggles. Never overtake a queued completion.
      enqueueMutation({ kind: "task:resolve", id, resolved });
      return { task: optimistic, queued: true };
    });
    pending.current.set(id, write);
    void write.then(({ task: updated, queued }) => {
      if (pending.current.get(id) !== write) return;
      pending.current.delete(id);
      patch(updated);
      client.setQueryData(queryKeys.task(id), updated);
      client.setQueryData<IssuesPayload>(queryKeys.tasks, (current) => current && ({
        ...current,
        issues: current.issues.map((row) => row.id === id ? { ...row, ...updated } : row),
      }));
      if (queued) return;
      void client.invalidateQueries({ queryKey: queryKeys.tasks });
      void client.invalidateQueries({ queryKey: queryKeys.projects });
      void client.invalidateQueries({ queryKey: queryKeys.goals });
    });
  }, [client, enqueueMutation, offline, onError, patch]);
}
