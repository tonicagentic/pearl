import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, Platform, type AppStateStatus } from "react-native";
import * as Crypto from "expo-crypto";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  currentStore,
  getLocal,
  putLocal,
  subscribeLocal,
  transaction,
} from "./offline/store";
import {
  actionEntity,
  advanceActivityVersions,
  executeAction,
  queuedActions,
  replaceReference,
  type RegisteredAction,
  type Replacement,
} from "./offline/actions";
import { remapQueries } from "./offline/query-cache";
import { captureMobileEvent, captureMobileException } from "./posthog";

import {
  deleteAutomationRequest,
  updateAutomationRequest,
} from "./automations-client";
import { patchFinanceTransaction } from "./finances-client";
import { invalidateFinanceQueries } from "./finance-invalidation";
import {
  createGoalRequest,
  deleteGoalRequest,
  fetchGoalWorkspace,
  updateGoalRequest,
  type GoalDto,
} from "./goals-client";
import { HttpError, isTransportFailure } from "./http";
import {
  createIssueRequest,
  deleteIssueRequest,
  fetchIssueRequest,
  setIssueResolvedRequest,
  updateIssueRequest,
  type CreateIssueInput,
  type IssueDto,
  type IssuesPayload,
} from "./issues-client";
import { useNetworkStatus } from "./network-status";
import {
  createNoteRequest,
  deleteNoteRequest,
  fetchNote,
  updateNoteRequest,
  type NoteDto,
  type NoteSummaryDto,
} from "./notes-client";
import {
  patchFeedCard,
  patchFeedPanel,
  type FeedCardPatchAction,
  type FeedPayload,
} from "./feed-client";
import { saveProfile, type ProfileFormInput } from "./profile-client";
import {
  createProjectRequest,
  deleteProjectRequest,
  fetchProjectWorkspace,
  updateProjectRequest,
  type ProjectDto,
} from "./projects-client";
import { queryKeys } from "./query-client";
import { saveWikiPage } from "./wiki-client";

const TEMP_ID_PREFIX = "temp:";

export function isTempId(id: string): boolean {
  return id.startsWith(TEMP_ID_PREFIX);
}

export function createTempId(): string {
  try {
    if (typeof Crypto.randomUUID === "function") {
      return `${TEMP_ID_PREFIX}${Crypto.randomUUID()}`;
    }
  } catch {
    // Fallback below for environments without native Crypto.
  }
  return `${TEMP_ID_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export type OfflineMutationOp =
  | RegisteredAction
  | {
      readonly kind: "task:create";
      readonly tempId: string;
      readonly payload: CreateIssueInput;
    }
  | {
      readonly kind: "task:update";
      readonly id: string;
      readonly payload: {
        readonly projectId?: string | null;
        readonly goalId?: string | null;
        readonly title?: string;
        readonly description?: string | null;
        readonly areaName?: string;
        readonly dueDate?: string | null;
        readonly reviewDate?: string | null;
      };
    }
  | {
      readonly kind: "task:resolve";
      readonly id: string;
      readonly resolved: boolean;
      readonly completionNote?: string;
    }
  | {
      readonly kind: "task:delete";
      readonly id: string;
    }
  | {
      readonly kind: "project:create";
      readonly tempId: string;
      readonly payload: {
        readonly name: string;
        readonly instructions?: string;
        readonly icon?: string | null;
        readonly color?: string | null;
      };
    }
  | {
      readonly kind: "project:update";
      readonly id: string;
      readonly payload: Record<string, unknown>;
    }
  | {
      readonly kind: "project:delete";
      readonly id: string;
    }
  | {
      readonly kind: "goal:create";
      readonly tempId: string;
      readonly payload: {
        readonly title: string;
        readonly projectId?: string | null;
        readonly targetDate?: string | null;
        readonly notes?: string | null;
      };
    }
  | {
      readonly kind: "goal:update";
      readonly id: string;
      readonly payload: {
        readonly title?: string;
        readonly status?: "active" | "done";
        readonly targetDate?: string | null;
        readonly notes?: string | null;
        readonly projectId?: string | null;
      };
    }
  | {
      readonly kind: "goal:delete";
      readonly id: string;
    }
  | {
      readonly kind: "note:create";
      readonly tempId: string;
      readonly payload: {
        readonly title?: string;
        readonly markdown?: string;
        readonly projectId?: string | null;
        readonly goalId?: string | null;
      };
    }
  | {
      readonly kind: "note:update";
      readonly id: string;
      readonly payload: {
        readonly title?: string;
        readonly markdown?: string;
        readonly projectId?: string | null;
        readonly goalId?: string | null;
      };
    }
  | {
      readonly kind: "note:delete";
      readonly id: string;
    }
  | {
      readonly kind: "wiki:update";
      readonly id: string;
      readonly payload: {
        readonly title: string;
        readonly markdown: string;
        readonly expectedVersion: number;
      };
    }
  | {
      readonly kind: "automation:toggle";
      readonly id: string;
      readonly enabled: boolean;
    }
  | {
      readonly kind: "automation:delete";
      readonly id: string;
    }
  | {
      readonly kind: "finance-txn:patch";
      readonly id: string;
      readonly payload: Record<string, unknown>;
    }
  | {
      readonly kind: "profile:update";
      readonly payload: ProfileFormInput;
      readonly expected: ProfileFormInput;
    }
  | {
      readonly kind: "feed:card-patch";
      readonly id: string;
      readonly action: FeedCardPatchAction;
      readonly snoozeUntil?: string;
    }
  | {
      readonly kind: "feed:panel-patch";
      readonly id: string;
      readonly payload: {
        readonly stateJson?: Record<string, unknown>;
        readonly archive?: boolean;
      };
    };

export type QueuedOfflineMutation = {
  readonly queueId: string;
  readonly enqueuedAt: string;
  readonly attempts: number;
  readonly op: OfflineMutationOp;
  readonly version?: number;
  readonly failure?: { message: string; remote?: unknown };
};

type EntityFamily =
  | "task"
  | "project"
  | "goal"
  | "note"
  | "wiki"
  | "automation"
  | "finance-txn"
  | "profile"
  | "feed";

function entityFamily(op: OfflineMutationOp): EntityFamily {
  return op.kind.split(":")[0] as EntityFamily;
}

/**
 * Pure FIFO queue reducer with op coalescing:
 * - Consecutive updates on the same (entity, id) merge payloads.
 * - Create + update on the same tempId merges into the create payload.
 * - Create + delete on the same tempId cancels both locally.
 * - Delete removes earlier pending updates/toggles for that same entity id.
 * - Repeated task:resolve / automation:toggle keep the latest boolean.
 */
export function enqueueCoalescedMutation(
  queue: readonly QueuedOfflineMutation[],
  op: OfflineMutationOp,
  nowIso: string = new Date().toISOString(),
): readonly QueuedOfflineMutation[] {
  const nextItem: QueuedOfflineMutation = {
    queueId: createTempId(),
    enqueuedAt: nowIso,
    attempts: 0,
    op,
  };

  if (op.kind === "profile:update") {
    const idx = queue.findIndex((item) => item.op.kind === "profile:update");
    if (idx >= 0) {
      const existing = queue[idx]!;
      const prev = existing.op as Extract<
        OfflineMutationOp,
        { kind: "profile:update" }
      >;
      return queue.map((item, i) =>
        i === idx
          ? {
              ...existing,
              enqueuedAt: nowIso,
              op: {
                kind: "profile:update",
                payload: { ...prev.payload, ...op.payload },
                // A later offline edit sees our optimistic value. Keep the
                // original server baseline when coalescing the same field.
                expected: { ...op.expected, ...prev.expected },
              },
            }
          : item,
      );
    }
    return [...queue, nextItem];
  }

  // Handle delete coalescing for any entity with an id.
  if (
    op.kind === "task:delete" ||
    op.kind === "project:delete" ||
    op.kind === "goal:delete" ||
    op.kind === "note:delete" ||
    op.kind === "automation:delete"
  ) {
    const family = entityFamily(op);
    const hasPendingCreate = queue.some(
      (item) =>
        entityFamily(item.op) === family &&
        "tempId" in item.op &&
        item.op.tempId === op.id,
    );
    const filtered = queue.filter((item) => {
      if (entityFamily(item.op) !== family) return true;
      if ("tempId" in item.op && item.op.tempId === op.id) return false;
      if ("id" in item.op && item.op.id === op.id) return false;
      return true;
    });
    // Created & deleted purely offline -> nothing to send to server.
    if (hasPendingCreate && isTempId(op.id)) {
      // A deleted local parent never reaches the server. Unfile its children
      // just as the server would, without dropping their independent edits.
      if (family === "project" || family === "goal") {
        const key = family === "project" ? "projectId" : "goalId";
        return filtered.map((item) => {
          if (!("payload" in item.op)) return item;
          const payload = item.op.payload as Record<string, unknown> | null;
          if (payload?.[key] !== op.id) return item;
          return {
            ...item,
            op: {
              ...item.op,
              payload: { ...payload, [key]: null },
            } as OfflineMutationOp,
          };
        });
      }
      return filtered;
    }
    return [...filtered, nextItem];
  }

  // Merge updates onto a pending create for the same tempId.
  if (
    (op.kind === "task:update" ||
      op.kind === "project:update" ||
      op.kind === "goal:update" ||
      op.kind === "note:update") &&
    isTempId(op.id)
  ) {
    const family = entityFamily(op);
    const createIdx = queue.findIndex(
      (item) =>
        entityFamily(item.op) === family &&
        "tempId" in item.op &&
        item.op.tempId === op.id,
    );
    // A PATCH can contain fields the create endpoint doesn't accept, or a
    // reference to a parent created later in the queue. Keep those in order.
    const separate =
      (op.kind === "goal:update" && op.payload.status !== undefined) ||
      (op.kind === "project:update" &&
        Object.keys(op.payload).some(
          (k) => !["name", "instructions", "color"].includes(k),
        )) ||
      Object.values(op.payload).some(
        (value) => typeof value === "string" && isTempId(value),
      );
    if (
      createIdx >= 0 &&
      !separate &&
      !queue.some(
        (item) =>
          item.op.kind === op.kind && "id" in item.op && item.op.id === op.id,
      )
    ) {
      const existing = queue[createIdx]!;
      const existingCreate = existing.op as {
        readonly kind: string;
        readonly tempId: string;
        readonly payload: Record<string, unknown>;
      };
      return queue.map((item, i) =>
        i === createIdx
          ? {
              ...existing,
              enqueuedAt: nowIso,
              op: {
                ...existingCreate,
                payload: { ...existingCreate.payload, ...op.payload },
              } as OfflineMutationOp,
            }
          : item,
      );
    }
  }

  // Merge consecutive updates on the same (kind, id).
  if (
    op.kind === "task:update" ||
    op.kind === "project:update" ||
    op.kind === "goal:update" ||
    op.kind === "note:update" ||
    op.kind === "wiki:update" ||
    op.kind === "finance-txn:patch"
  ) {
    const idx = queue.length - 1;
    const last = queue[idx]?.op;
    if (last?.kind === op.kind && "id" in last && last.id === op.id) {
      const existing = queue[idx]!;
      const prevPayload = (
        existing.op as { readonly payload: Record<string, unknown> }
      ).payload;
      return queue.map((item, i) =>
        i === idx
          ? {
              ...existing,
              enqueuedAt: nowIso,
              op: {
                ...existing.op,
                payload: { ...prevPayload, ...op.payload },
              } as OfflineMutationOp,
            }
          : item,
      );
    }
  }

  // Keep latest boolean for task:resolve or automation:toggle.
  if (op.kind === "task:resolve" || op.kind === "automation:toggle") {
    const idx = queue.findIndex(
      (item) =>
        item.op.kind === op.kind && "id" in item.op && item.op.id === op.id,
    );
    if (idx >= 0) {
      const existing = queue[idx]!;
      return queue.map((item, i) =>
        i === idx ? { ...existing, enqueuedAt: nowIso, op } : item,
      );
    }
  }

  return [...queue, nextItem];
}

/** Rewrite all subsequent queued ops referencing `tempId` to use `serverId`. */
export function rewriteQueuedTempId(
  queue: readonly QueuedOfflineMutation[],
  _family: "task" | "project" | "goal" | "note",
  tempId: string,
  serverId: string,
): readonly QueuedOfflineMutation[] {
  return replaceReference(queue, tempId, serverId);
}

export function isRetryableMutationError(error: unknown): boolean {
  if (isTransportFailure(error)) return true;
  if (error instanceof HttpError) {
    return error.status >= 500 || error.status === 408 || error.status === 429;
  }
  return false;
}

async function executeQueuedOp(
  { op, queueId, version }: QueuedOfflineMutation,
  queryClient: QueryClient,
): Promise<{
  readonly apply?: () => void;
  readonly wikiVersion?: number;
  readonly savedAt?: string;
  readonly replaced?: Replacement & {
    readonly family?: "task" | "project" | "goal" | "note";
  };
}> {
  const headers: Record<string, string> = { "Idempotency-Key": queueId };
  if (version !== undefined)
    headers["If-Unmodified-Since-Ms"] = String(version);
  switch (op.kind) {
    case "registered": {
      const result = await executeAction(op, queueId, queryClient);
      return result ? { replaced: result } : {};
    }
    case "task:create": {
      const created = await createIssueRequest(op.payload, headers);
      const apply = () => {
        queryClient.setQueryData<IssuesPayload>(queryKeys.tasks, (current) => {
          if (!current) return current;
          const exists = current.issues.some((row) => row.id === op.tempId);
          return {
            ...current,
            issues: exists
              ? current.issues.map((row) =>
                  row.id === op.tempId ? created : row,
                )
              : [
                  created,
                  ...current.issues.filter((row) => row.id !== created.id),
                ],
          };
        });
        queryClient.setQueryData<IssueDto>(queryKeys.task(created.id), created);
        queryClient.removeQueries({ queryKey: queryKeys.task(op.tempId) });
      };
      return {
        apply,
        savedAt: created.updatedAt,
        replaced: { family: "task", tempId: op.tempId, serverId: created.id },
      };
    }
    case "task:update": {
      const updated = await updateIssueRequest(op.id, op.payload, headers);
      const apply = () => {
        queryClient.setQueryData<IssueDto>(queryKeys.task(updated.id), updated);
        queryClient.setQueryData<IssuesPayload>(queryKeys.tasks, (current) =>
          current
            ? {
                ...current,
                issues: current.issues.map((row) =>
                  row.id === updated.id ? { ...row, ...updated } : row,
                ),
              }
            : current,
        );
      };
      return { apply, savedAt: updated.updatedAt };
    }
    case "task:resolve": {
      const updated = await setIssueResolvedRequest(
        op.id,
        op.resolved,
        headers,
        op.completionNote,
      );
      const apply = () => {
        queryClient.setQueryData<IssueDto>(queryKeys.task(updated.id), updated);
        queryClient.setQueryData<IssuesPayload>(queryKeys.tasks, (current) =>
          current
            ? {
                ...current,
                issues: current.issues.map((row) =>
                  row.id === updated.id ? { ...row, ...updated } : row,
                ),
              }
            : current,
        );
      };
      return { apply, savedAt: updated.updatedAt };
    }
    case "task:delete": {
      await deleteIssueRequest(op.id, headers);
      queryClient.removeQueries({ queryKey: queryKeys.task(op.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      return {};
    }
    case "project:create": {
      const created = await createProjectRequest(
        {
          name: op.payload.name,
          instructions: op.payload.instructions,
          iconKey: op.payload.icon,
          color: op.payload.color as never,
        },
        headers,
      );
      const apply = () => {
        queryClient.setQueryData<readonly ProjectDto[]>(
          queryKeys.projects,
          (current) =>
            current
              ? current.map((row) => (row.id === op.tempId ? created : row))
              : [created],
        );
      };
      return {
        apply,
        savedAt: created.updatedAt,
        replaced: {
          family: "project",
          tempId: op.tempId,
          serverId: created.id,
        },
      };
    }
    case "project:update": {
      const updated = await updateProjectRequest(
        op.id,
        op.payload as never,
        headers,
      );
      const apply = () => {
        queryClient.setQueryData<readonly ProjectDto[]>(
          queryKeys.projects,
          (current) =>
            current
              ? current.map((row) =>
                  row.id === updated.id ? { ...row, ...updated } : row,
                )
              : current,
        );
        void queryClient.invalidateQueries({
          queryKey: queryKeys.project(op.id),
        });
      };
      return { apply, savedAt: updated.updatedAt };
    }
    case "project:delete": {
      await deleteProjectRequest(op.id, headers);
      queryClient.removeQueries({ queryKey: queryKeys.project(op.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      return {};
    }
    case "goal:create": {
      const created = await createGoalRequest(op.payload, headers);
      const apply = () => {
        queryClient.setQueryData<readonly GoalDto[]>(
          queryKeys.goals,
          (current) =>
            current
              ? current.map((row) => (row.id === op.tempId ? created : row))
              : [created],
        );
      };
      return {
        apply,
        savedAt: created.updatedAt,
        replaced: { family: "goal", tempId: op.tempId, serverId: created.id },
      };
    }
    case "goal:update": {
      const updated = await updateGoalRequest(op.id, op.payload, headers);
      const apply = () => {
        queryClient.setQueryData<readonly GoalDto[]>(
          queryKeys.goals,
          (current) =>
            current
              ? current.map((row) =>
                  row.id === updated.id ? { ...row, ...updated } : row,
                )
              : current,
        );
        void queryClient.invalidateQueries({ queryKey: queryKeys.goal(op.id) });
      };
      return { apply, savedAt: updated.updatedAt };
    }
    case "goal:delete": {
      await deleteGoalRequest(op.id, headers);
      queryClient.removeQueries({ queryKey: queryKeys.goal(op.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
      return {};
    }
    case "note:create": {
      const created = await createNoteRequest(op.payload, headers);
      const apply = () => {
        queryClient.setQueryData<NoteDto>(queryKeys.note(created.id), created);
        queryClient.setQueryData<readonly NoteSummaryDto[]>(
          queryKeys.notes,
          (current) =>
            current
              ? current.map((row) =>
                  row.id === op.tempId
                    ? {
                        ...row,
                        id: created.id,
                        title: created.title,
                        updatedAt: created.updatedAt,
                      }
                    : row,
                )
              : current,
        );
        queryClient.removeQueries({ queryKey: queryKeys.note(op.tempId) });
      };
      return {
        apply,
        savedAt: created.updatedAt,
        replaced: { family: "note", tempId: op.tempId, serverId: created.id },
      };
    }
    case "note:update": {
      const updated = await updateNoteRequest(op.id, op.payload, headers);
      const apply = () => {
        queryClient.setQueryData<NoteDto>(queryKeys.note(updated.id), updated);
        void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
      };
      return { apply, savedAt: updated.updatedAt };
    }
    case "note:delete": {
      await deleteNoteRequest(op.id, headers);
      queryClient.removeQueries({ queryKey: queryKeys.note(op.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
      return {};
    }
    case "wiki:update": {
      const result = await saveWikiPage(op.id, op.payload);
      if (
        !result.ok &&
        (result.page.markdown !== op.payload.markdown ||
          result.page.title !== op.payload.title)
      ) {
        throw new HttpError(
          "This wiki page changed on another device.",
          409,
          result.page,
        );
      }
      return {
        wikiVersion: result.page.version,
        apply: () => {
          queryClient.setQueryData(
            queryKeys.wikiPage(result.page.id),
            result.page,
          );
          void queryClient.invalidateQueries({ queryKey: queryKeys.wiki });
        },
      };
    }
    case "automation:toggle": {
      await updateAutomationRequest(op.id, { enabled: op.enabled });
      void queryClient.invalidateQueries({ queryKey: queryKeys.automations });
      return {};
    }
    case "automation:delete": {
      await deleteAutomationRequest(op.id);
      void queryClient.invalidateQueries({ queryKey: queryKeys.automations });
      return {};
    }
    case "finance-txn:patch": {
      await patchFinanceTransaction(op.id, op.payload as never);
      void invalidateFinanceQueries(queryClient);
      return {};
    }
    case "profile:update": {
      // Older queued edits have no reviewed baseline. Ask for review rather
      // than replaying an unguarded overwrite after a newer chat edit.
      const saved = await saveProfile(op.payload, op.expected ?? {});
      return {
        apply: () => queryClient.setQueryData(queryKeys.profile, saved),
      };
    }
    case "feed:card-patch": {
      await patchFeedCard(op.id, {
        action: op.action,
        snoozeUntil: op.snoozeUntil,
      });
      queryClient.setQueryData<FeedPayload>(queryKeys.feed, (current) => {
        if (!current) return current;
        return {
          ...current,
          cards: current.cards.filter((card) => card.id !== op.id),
        };
      });
      return {};
    }
    case "feed:panel-patch": {
      await patchFeedPanel(op.id, op.payload);
      queryClient.setQueryData<FeedPayload>(queryKeys.feed, (current) => {
        if (!current) return current;
        if (op.payload.archive) {
          return {
            ...current,
            panels: current.panels.filter((panel) => panel.id !== op.id),
          };
        }
        if (!op.payload.stateJson) return current;
        return {
          ...current,
          panels: current.panels.map((panel) =>
            panel.id === op.id
              ? { ...panel, stateJson: op.payload.stateJson! }
              : panel,
          ),
        };
      });
      return {};
    }
  }
}

function invalidateForFailedOp(
  op: OfflineMutationOp,
  queryClient: QueryClient,
) {
  if (op.kind === "registered") {
    if (op.action.startsWith("finance:"))
      void invalidateFinanceQueries(queryClient);
    else
      void queryClient.invalidateQueries({
        refetchType: "active",
        predicate: ({ queryKey }) =>
          [
            "notes",
            "wiki",
            "projects",
            "goals",
            "tasks",
            "library",
            "quotes",
            "skills",
            "memories",
            "capabilities",
            "custom-agents",
            "automations",
            "jobs",
            "profile",
            "feed",
          ].includes(String(queryKey[0])),
      });
    return;
  }
  const family = entityFamily(op);
  switch (family) {
    case "task":
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      break;
    case "project":
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      break;
    case "goal":
      void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
      break;
    case "note":
      void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
      break;
    case "wiki":
      void queryClient.invalidateQueries({ queryKey: queryKeys.wiki });
      break;
    case "automation":
      void queryClient.invalidateQueries({ queryKey: queryKeys.automations });
      break;
    case "finance-txn":
      void invalidateFinanceQueries(queryClient);
      break;
    case "profile":
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile });
      break;
    case "feed":
      void queryClient.invalidateQueries({ queryKey: queryKeys.feed });
      break;
  }
}

async function conflictRecord(op: OfflineMutationOp) {
  if (!("id" in op)) return;
  switch (entityFamily(op)) {
    case "note":
      return fetchNote(op.id);
    case "task":
      return fetchIssueRequest(op.id);
    case "goal":
      return (await fetchGoalWorkspace(op.id)).goal;
    case "project":
      return (await fetchProjectWorkspace(op.id)).project;
  }
}

type OfflineDownloadProgress =
  | { readonly kind: "downloading"; readonly done: number; readonly total: number }
  | { readonly kind: "delayed" };

export type OfflineSyncStatusValue = {
  readonly pendingCount: number;
  readonly failures: readonly QueuedOfflineMutation[];
  readonly resolve: (
    queueId: string,
    choice: "retry" | "discard" | "overwrite",
  ) => void;
  readonly progress: OfflineDownloadProgress | null;
  readonly setProgress: (progress: OfflineDownloadProgress | null) => void;
  readonly syncing: boolean;
  readonly lastSyncError: string | null;
  readonly enqueueMutation: (op: OfflineMutationOp) => void;
  readonly flushNow: () => Promise<void>;
  readonly clearSyncError: () => void;
};

const OfflineSyncContext = createContext<OfflineSyncStatusValue | null>(null);

/** A rejected parent blocks descendants, never unrelated records. */
export function nextReplay(
  queue: readonly QueuedOfflineMutation[],
  deferred?: ReadonlySet<string>,
) {
  const blocked = new Set<string>();
  const dependencies: string[] = [];
  for (const item of queue) {
    const entity = actionEntity(item);
    if (
      !item.failure &&
      !deferred?.has(item.queueId) &&
      !blocked.has(entity) &&
      !dependencies.some((id) => JSON.stringify(item.op).includes(id))
    ) {
      return item;
    }
    blocked.add(entity);
    if ("tempId" in item.op) dependencies.push(item.op.tempId);
    else if (item.op.kind === "registered") {
      dependencies.push(
        ...(JSON.stringify(item.op).match(/temp:[\w-]+/g) ?? []),
      );
    }
  }
}

export function OfflineMutationProvider({
  accountKey,
  children,
}: {
  readonly accountKey: string;
  readonly children?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const { offline, reportNetworkFailure, reportNetworkSuccess } =
    useNetworkStatus();
  const [store] = useState(currentStore);
  const [queue, setQueue] = useState(queuedActions);
  const [progress, setProgress] = useState<OfflineDownloadProgress | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);

  const queueRef = useRef<readonly QueuedOfflineMutation[]>(queue);
  const offlineRef = useRef(offline);
  const flushingRef = useRef(false);
  const accountRef = useRef(accountKey);

  useEffect(() => {
    offlineRef.current = offline;
  }, [offline]);

  useEffect(() => {
    accountRef.current = accountKey;
    return () => {
      accountRef.current = "signed-out";
    };
  }, [accountKey]);

  const read = useCallback(
    () => (store ? queuedActions() : queueRef.current),
    [store],
  );
  const commitQueue = useCallback(
    (next: readonly QueuedOfflineMutation[]) => {
      if (store && store !== currentStore()) return;
      if (store) {
        putLocal("outbox", next);
        return;
      }
      queueRef.current = next;
      setQueue(next);
    },
    [store],
  );

  const flushNow = useCallback(async () => {
    if (
      flushingRef.current ||
      offlineRef.current ||
      accountRef.current === "signed-out" ||
      currentStore() !== store
    ) {
      return;
    }
    if (!nextReplay(read())) return;

    flushingRef.current = true;
    setSyncing(true);
    const activeAccount = accountRef.current;
    const deferred = new Set<string>();

    try {
      while (
        currentStore() === store &&
        !offlineRef.current &&
        accountRef.current === activeAccount
      ) {
        const head = nextReplay(read(), deferred);
        if (!head) break;
        // Freeze attempted payloads. A second edit during flight gets its own
        // idempotency key and will use the first response's server version.
        commitQueue(
          read().map((item) =>
            item.queueId === head.queueId
              ? { ...item, attempts: item.attempts + 1 }
              : item,
          ),
        );
        try {
          const result = await executeQueuedOp(head, queryClient);
          if (accountRef.current !== activeAccount || store !== currentStore())
            break;
          reportNetworkSuccess();
          const acknowledge = () => {
            let rest = read().filter((item) => item.queueId !== head.queueId);
            const sameEntity = (item: QueuedOfflineMutation) =>
              actionEntity(item) === actionEntity(head);
            // Commit a response with its receipt, never over a newer local edit.
            if (!rest.some(sameEntity)) result.apply?.();
            const wikiVersion = result.wikiVersion;
            if (wikiVersion !== undefined) {
              const next = rest.find(sameEntity);
              if (next?.op.kind === "wiki:update") {
                const op = {
                  ...next.op,
                  payload: { ...next.op.payload, expectedVersion: wikiVersion },
                };
                rest = rest.map((item) =>
                  item === next ? { ...item, op } : item,
                );
              }
            }
            if (result.savedAt) {
              const version = Date.parse(result.savedAt);
              rest = rest.map((item) =>
                actionEntity(item) === actionEntity(head)
                  ? { ...item, version }
                  : item,
              );
            }
            if (result.replaced) {
              const { tempId, serverId, parentVersions } = result.replaced;
              rest = replaceReference(rest, tempId, serverId);
              if (store) remapQueries(queryClient, tempId, serverId);
              if (store && parentVersions) {
                rest = advanceActivityVersions(rest, parentVersions);
              }
            }
            // Remapping can publish a cached temporary row with a local
            // timestamp. The server receipt owns the concurrency token.
            if (store && result.savedAt) {
              const id = result.replaced?.serverId ?? ("id" in head.op ? head.op.id : "");
              putLocal(`version:${entityFamily(head.op)}:${id}`, Date.parse(result.savedAt));
            }
            commitQueue(rest);
          };
          if (store) transaction(acknowledge);
          else acknowledge();
          if (!deferred.size) setLastSyncError(null);
        } catch (cause) {
          if (accountRef.current !== activeAccount || store !== currentStore())
            break;
          if (
            cause instanceof HttpError &&
            cause.status === 404 &&
            head.op.kind.endsWith(":delete")
          ) {
            commitQueue(read().filter((item) => item.queueId !== head.queueId));
            continue;
          }
          if (isRetryableMutationError(cause)) {
            setLastSyncError("Waiting to retry sync.");
            if (isTransportFailure(cause)) {
              reportNetworkFailure();
              break;
            }
            if (cause instanceof HttpError && cause.status === 429) break;
            // A single unavailable endpoint need not stall other resources.
            deferred.add(head.queueId);
            continue;
          }
          const message =
            cause instanceof Error ? cause.message : "A change needs review.";
          const remote =
            cause instanceof HttpError && cause.status === 409
              ? head.op.kind === "wiki:update"
                ? cause.body
                : await conflictRecord(head.op).catch(() => undefined)
              : undefined;
          if (accountRef.current !== activeAccount || store !== currentStore())
            break;
          const failure = { message, remote };
          commitQueue(
            read().map((item) =>
              item.queueId === head.queueId ? { ...item, failure } : item,
            ),
          );
          if (head.op.kind === "finance-txn:patch")
            invalidateForFailedOp(head.op, queryClient);
          setLastSyncError(message);
          captureMobileEvent("offline_sync_failed", { kind: head.op.kind });
          captureMobileException(cause);
        }
      }
    } finally {
      flushingRef.current = false;
      setSyncing(false);
    }
  }, [
    commitQueue,
    queryClient,
    reportNetworkFailure,
    reportNetworkSuccess,
    read,
    store,
  ]);

  useEffect(() => {
    if (!store) return;
    return subscribeLocal(() => {
      if (currentStore() !== store) return;
      const loaded = read();
      if (JSON.stringify(loaded) === JSON.stringify(queueRef.current)) return;
      const prior = new Set(queueRef.current.map(item => item.queueId));
      const added = loaded.some(item => !item.attempts && !item.failure && !prior.has(item.queueId));
      queueRef.current = loaded;
      setQueue(loaded);
      if (added && !offlineRef.current && !flushingRef.current) void flushNow();
    });
  }, [read, store, flushNow]);

  // Replay FIFO when network comes back online.
  useEffect(() => {
    if (!offline) queueMicrotask(() => void flushNow());
  }, [offline, flushNow]);

  useEffect(() => {
    if (offline || syncing) return;
    const next = nextReplay(queue);
    if (!next?.attempts) return;
    const timer = setTimeout(
      () => void flushNow(),
      Math.min(120_000, 2000 * 2 ** next.attempts),
    );
    return () => clearTimeout(timer);
  }, [offline, syncing, queue, flushNow]);

  // Replay on app foreground.
  useEffect(() => {
    const sub = AppState.addEventListener(
      "change",
      (status: AppStateStatus) => {
        if (
          status === "active" &&
          !offlineRef.current &&
          queueRef.current.length > 0
        ) {
          void flushNow();
        }
      },
    );
    return () => sub.remove();
  }, [flushNow]);

  const enqueueMutation = useCallback(
    (op: OfflineMutationOp) => {
      if (Platform.OS !== "web" && !store && offlineRef.current) {
        throw new Error(
          "Encrypted storage is unavailable. Reconnect before saving.",
        );
      }
      if (store !== currentStore())
        throw new Error("Unlock this workspace before saving.");
      const old = read();
      const barrier = old.reduce(
        (n, item, index) =>
          item.attempts || item.failure || item.op.kind === "registered"
            ? index + 1
            : n,
        0,
      );
      const next = enqueueCoalescedMutation(old.slice(barrier), op);
      const version =
        "id" in op
          ? getLocal<number>(`version:${entityFamily(op)}:${op.id}`)
          : undefined;
      commitQueue([
        ...old.slice(0, barrier),
        ...next.map((item) =>
          version && item.op === op ? { ...item, version } : item,
        ),
      ]);
      if (!store && !offlineRef.current) void flushNow();
    },
    [commitQueue, flushNow, read, store],
  );

  const clearSyncError = useCallback(() => setLastSyncError(null), []);
  const resolve = useCallback<OfflineSyncStatusValue["resolve"]>(
    (id, choice) => {
      const item = read().find((item) => item.queueId === id);
      if (!item?.failure) return;
      const remote = item.failure.remote as
        | { version?: number; updatedAt?: string }
        | undefined;
      const retry = {
        ...item,
        failure: undefined,
        version:
          choice === "overwrite" && remote?.updatedAt
            ? Date.parse(remote.updatedAt)
            : item.version,
      };
      if (
        choice === "overwrite" &&
        retry.op.kind === "wiki:update" &&
        remote?.version
      ) {
        retry.op = {
          ...retry.op,
          payload: { ...retry.op.payload, expectedVersion: remote.version },
        };
      }
      commitQueue(
        read().flatMap((entry) =>
          entry.queueId !== id ? [entry] : choice === "discard" ? [] : [retry],
        ),
      );
      if (choice === "discard") invalidateForFailedOp(item.op, queryClient);
      clearSyncError();
      if (!offlineRef.current) void flushNow();
    },
    [read, commitQueue, flushNow, queryClient, clearSyncError],
  );

  const value = useMemo<OfflineSyncStatusValue>(
    () => ({
      pendingCount: queue.filter((item) => !item.failure).length,
      failures: queue.filter((item) => item.failure),
      progress,
      setProgress,
      resolve,
      syncing,
      lastSyncError,
      enqueueMutation,
      flushNow,
      clearSyncError,
    }),
    [
      queue,
      progress,
      resolve,
      syncing,
      lastSyncError,
      enqueueMutation,
      flushNow,
      clearSyncError,
    ],
  );

  return (
    <OfflineSyncContext.Provider value={value}>
      {children}
    </OfflineSyncContext.Provider>
  );
}

const NOOP_SYNC_STATUS: OfflineSyncStatusValue = {
  pendingCount: 0,
  failures: [],
  progress: null,
  setProgress: () => {},
  resolve: () => {},
  syncing: false,
  lastSyncError: null,
  enqueueMutation: () => {},
  flushNow: async () => {},
  clearSyncError: () => {},
};

export function useOfflineSyncStatus(): OfflineSyncStatusValue {
  return useContext(OfflineSyncContext) ?? NOOP_SYNC_STATUS;
}
