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
import { Directory, File } from "expo-file-system";
import * as Crypto from "expo-crypto";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  accountStorageSlug,
  domainCacheRootDirectory,
  removeLegacyDocumentDomainDir,
} from "./local-data-wipe";

import {
  deleteAutomationRequest,
  updateAutomationRequest,
} from "./automations-client";
import { patchFinanceTransaction } from "./finances-client";
import { invalidateFinanceQueries } from "./finance-invalidation";
import {
  createGoalRequest,
  deleteGoalRequest,
  updateGoalRequest,
  type GoalDto,
} from "./goals-client";
import { HttpError, isTransportFailure } from "./http";
import {
  createIssueRequest,
  deleteIssueRequest,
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
  | {
      readonly kind: "task:create";
      readonly tempId: string;
      readonly payload: CreateIssueInput;
    }
  | {
      readonly kind: "task:update";
      readonly id: string;
      readonly payload: {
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
    if (createIdx >= 0) {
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
    const idx = queue.findIndex(
      (item) => item.op.kind === op.kind && "id" in item.op && item.op.id === op.id,
    );
    if (idx >= 0) {
      const existing = queue[idx]!;
      const prevPayload = (existing.op as { readonly payload: Record<string, unknown> })
        .payload;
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
      (item) => item.op.kind === op.kind && "id" in item.op && item.op.id === op.id,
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
  family: "task" | "project" | "goal" | "note",
  tempId: string,
  serverId: string,
): readonly QueuedOfflineMutation[] {
  return queue.map((item) => {
    const op = item.op;
    if (entityFamily(op) === family && "id" in op && op.id === tempId) {
      return { ...item, op: { ...op, id: serverId } as OfflineMutationOp };
    }
    if (family === "project") {
      if (
        (op.kind === "goal:create" || op.kind === "goal:update" || op.kind === "note:create" || op.kind === "note:update") &&
        op.payload.projectId === tempId
      ) {
        return {
          ...item,
          op: {
            ...op,
            payload: { ...op.payload, projectId: serverId },
          } as OfflineMutationOp,
        };
      }
    }
    if (family === "goal") {
      if (
        (op.kind === "note:create" || op.kind === "note:update") &&
        op.payload.goalId === tempId
      ) {
        return {
          ...item,
          op: {
            ...op,
            payload: { ...op.payload, goalId: serverId },
          } as OfflineMutationOp,
        };
      }
    }
    return item;
  });
}

export function isRetryableMutationError(error: unknown): boolean {
  if (isTransportFailure(error)) return true;
  if (error instanceof HttpError) {
    return error.status >= 500 || error.status === 408 || error.status === 429;
  }
  return false;
}

async function outboxFile(accountKey: string): Promise<File> {
  removeLegacyDocumentDomainDir();
  const root = domainCacheRootDirectory();
  const dir = new Directory(root, await accountStorageSlug(accountKey));
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return new File(dir, "outbox.json");
}

async function readOutbox(
  accountKey: string,
): Promise<readonly QueuedOfflineMutation[]> {
  if (Platform.OS === "web" || !accountKey || accountKey === "signed-out") {
    return [];
  }
  try {
    const file = await outboxFile(accountKey);
    if (!file.exists) return [];
    const parsed = JSON.parse(await file.text()) as unknown;
    return Array.isArray(parsed) ? (parsed as QueuedOfflineMutation[]) : [];
  } catch {
    return [];
  }
}

async function writeOutbox(
  accountKey: string,
  queue: readonly QueuedOfflineMutation[],
): Promise<void> {
  if (Platform.OS === "web" || !accountKey || accountKey === "signed-out") {
    return;
  }
  try {
    const file = await outboxFile(accountKey);
    if (file.exists) {
      file.create({ overwrite: true });
    } else {
      file.create();
    }
    await file.write(JSON.stringify(queue));
  } catch {
    // Best-effort persistence.
  }
}

async function executeQueuedOp(
  op: OfflineMutationOp,
  queryClient: QueryClient,
): Promise<{
  readonly replaced?: {
    readonly family: "task" | "project" | "goal" | "note";
    readonly tempId: string;
    readonly serverId: string;
  };
}> {
  switch (op.kind) {
    case "task:create": {
      const created = await createIssueRequest(op.payload);
      queryClient.setQueryData<IssuesPayload>(queryKeys.tasks, (current) => {
        if (!current) return current;
        const exists = current.issues.some((row) => row.id === op.tempId);
        return {
          ...current,
          issues: exists
            ? current.issues.map((row) => (row.id === op.tempId ? created : row))
            : [created, ...current.issues.filter((row) => row.id !== created.id)],
        };
      });
      queryClient.setQueryData<IssueDto>(queryKeys.task(created.id), created);
      queryClient.removeQueries({ queryKey: queryKeys.task(op.tempId) });
      return {
        replaced: { family: "task", tempId: op.tempId, serverId: created.id },
      };
    }
    case "task:update": {
      const updated = await updateIssueRequest(op.id, op.payload);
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
      return {};
    }
    case "task:resolve": {
      const updated = await setIssueResolvedRequest(op.id, op.resolved);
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
      return {};
    }
    case "task:delete": {
      await deleteIssueRequest(op.id);
      queryClient.removeQueries({ queryKey: queryKeys.task(op.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      return {};
    }
    case "project:create": {
      const created = await createProjectRequest({
        name: op.payload.name,
        instructions: op.payload.instructions,
        iconKey: op.payload.icon,
        color: op.payload.color as never,
      });
      queryClient.setQueryData<readonly ProjectDto[]>(
        queryKeys.projects,
        (current) =>
          current
            ? current.map((row) => (row.id === op.tempId ? created : row))
            : [created],
      );
      return {
        replaced: {
          family: "project",
          tempId: op.tempId,
          serverId: created.id,
        },
      };
    }
    case "project:update": {
      const updated = await updateProjectRequest(op.id, op.payload as never);
      queryClient.setQueryData<readonly ProjectDto[]>(
        queryKeys.projects,
        (current) =>
          current
            ? current.map((row) =>
                row.id === updated.id ? { ...row, ...updated } : row,
              )
            : current,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.project(op.id) });
      return {};
    }
    case "project:delete": {
      await deleteProjectRequest(op.id);
      queryClient.removeQueries({ queryKey: queryKeys.project(op.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      return {};
    }
    case "goal:create": {
      const created = await createGoalRequest(op.payload);
      queryClient.setQueryData<readonly GoalDto[]>(queryKeys.goals, (current) =>
        current
          ? current.map((row) => (row.id === op.tempId ? created : row))
          : [created],
      );
      return {
        replaced: { family: "goal", tempId: op.tempId, serverId: created.id },
      };
    }
    case "goal:update": {
      const updated = await updateGoalRequest(op.id, op.payload);
      queryClient.setQueryData<readonly GoalDto[]>(queryKeys.goals, (current) =>
        current
          ? current.map((row) =>
              row.id === updated.id ? { ...row, ...updated } : row,
            )
          : current,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.goal(op.id) });
      return {};
    }
    case "goal:delete": {
      await deleteGoalRequest(op.id);
      queryClient.removeQueries({ queryKey: queryKeys.goal(op.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
      return {};
    }
    case "note:create": {
      const created = await createNoteRequest(op.payload);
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
      return {
        replaced: { family: "note", tempId: op.tempId, serverId: created.id },
      };
    }
    case "note:update": {
      const updated = await updateNoteRequest(op.id, op.payload);
      queryClient.setQueryData<NoteDto>(queryKeys.note(updated.id), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
      return {};
    }
    case "note:delete": {
      await deleteNoteRequest(op.id);
      queryClient.removeQueries({ queryKey: queryKeys.note(op.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
      return {};
    }
    case "wiki:update": {
      const result = await saveWikiPage(op.id, op.payload);
      if (result.ok) {
        queryClient.setQueryData(queryKeys.wikiPage(result.page.id), result.page);
      } else {
        queryClient.setQueryData(queryKeys.wikiPage(result.page.id), result.page);
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.wiki });
      return {};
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
      const saved = await saveProfile(op.payload);
      queryClient.setQueryData(queryKeys.profile, saved);
      return {};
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

function invalidateForFailedOp(op: OfflineMutationOp, queryClient: QueryClient) {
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

export type OfflineSyncStatusValue = {
  readonly pendingCount: number;
  readonly syncing: boolean;
  readonly lastSyncError: string | null;
  readonly enqueueMutation: (op: OfflineMutationOp) => void;
  readonly flushNow: () => Promise<void>;
  readonly clearSyncError: () => void;
};

const OfflineSyncContext = createContext<OfflineSyncStatusValue | null>(null);

export function OfflineMutationProvider({
  accountKey,
  children,
}: {
  readonly accountKey: string;
  readonly children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const { offline, reportNetworkFailure, reportNetworkSuccess } =
    useNetworkStatus();
  const [queue, setQueue] = useState<readonly QueuedOfflineMutation[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);

  const queueRef = useRef<readonly QueuedOfflineMutation[]>(queue);
  const offlineRef = useRef(offline);
  const flushingRef = useRef(false);
  const accountRef = useRef(accountKey);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    offlineRef.current = offline;
  }, [offline]);

  useEffect(() => {
    accountRef.current = accountKey;
  }, [accountKey]);

  const commitQueue = useCallback(
    (next: readonly QueuedOfflineMutation[]) => {
      queueRef.current = next;
      setQueue(next);
      void writeOutbox(accountRef.current, next);
    },
    [],
  );

  const flushNow = useCallback(async () => {
    if (
      flushingRef.current ||
      offlineRef.current ||
      accountRef.current === "signed-out"
    ) {
      return;
    }
    if (queueRef.current.length === 0) return;

    flushingRef.current = true;
    setSyncing(true);
    const activeAccount = accountRef.current;

    try {
      while (
        queueRef.current.length > 0 &&
        !offlineRef.current &&
        accountRef.current === activeAccount
      ) {
        const head = queueRef.current[0]!;
        try {
          const result = await executeQueuedOp(head.op, queryClient);
          if (accountRef.current !== activeAccount) break;
          reportNetworkSuccess();
          // A second edit may have merged into the in-flight patch. Replay
          // the newer payload instead of discarding it with the old response.
          if (head.op.kind === "finance-txn:patch" && queueRef.current[0] !== head) continue;
          let rest: readonly QueuedOfflineMutation[] = queueRef.current.slice(1);
          if (result.replaced) {
            rest = rewriteQueuedTempId(
              rest,
              result.replaced.family,
              result.replaced.tempId,
              result.replaced.serverId,
            );
          }
          commitQueue(rest);
          setLastSyncError(null);
        } catch (cause) {
          if (accountRef.current !== activeAccount) break;
          if (head.op.kind === "finance-txn:patch" && queueRef.current[0] !== head) continue;
          if (isRetryableMutationError(cause)) {
            if (isTransportFailure(cause)) {
              reportNetworkFailure();
            }
            const bumped = queueRef.current.map((item, idx) =>
              idx === 0 ? { ...item, attempts: item.attempts + 1 } : item,
            );
            commitQueue(bumped);
            break;
          }
          // Permanent 4xx error — quarantine op and restore server truth.
          commitQueue(queueRef.current.slice(1));
          invalidateForFailedOp(head.op, queryClient);
          setLastSyncError(
            cause instanceof Error
              ? cause.message
              : "A queued change could not be synced.",
          );
        }
      }
    } finally {
      flushingRef.current = false;
      setSyncing(false);
    }
  }, [commitQueue, queryClient, reportNetworkFailure, reportNetworkSuccess]);

  // Hydrate persisted outbox whenever accountKey changes.
  useEffect(() => {
    let cancelled = false;
    // Clear the prior account immediately, even when signed out or storage fails.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQueue([]);
    queueRef.current = [];
    setLastSyncError(null);
    if (!accountKey || accountKey === "signed-out") return;
    void readOutbox(accountKey).then((loaded) => {
      if (cancelled) return;
      queueRef.current = loaded;
      setQueue(loaded);
      if (loaded.length > 0 && !offlineRef.current) {
        void flushNow();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [accountKey, flushNow]);

  // Replay FIFO when network comes back online.
  useEffect(() => {
    if (!offline && queueRef.current.length > 0) {
      void flushNow();
    }
  }, [offline, flushNow]);

  // Replay on app foreground.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (status: AppStateStatus) => {
      if (status === "active" && !offlineRef.current && queueRef.current.length > 0) {
        void flushNow();
      }
    });
    return () => sub.remove();
  }, [flushNow]);

  const enqueueMutation = useCallback(
    (op: OfflineMutationOp) => {
      const next = enqueueCoalescedMutation(queueRef.current, op);
      commitQueue(next);
      if (!offlineRef.current) {
        void flushNow();
      }
    },
    [commitQueue, flushNow],
  );

  const clearSyncError = useCallback(() => setLastSyncError(null), []);

  const value = useMemo<OfflineSyncStatusValue>(
    () => ({
      pendingCount: queue.length,
      syncing,
      lastSyncError,
      enqueueMutation,
      flushNow,
      clearSyncError,
    }),
    [
      queue.length,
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
  syncing: false,
  lastSyncError: null,
  enqueueMutation: () => {},
  flushNow: async () => {},
  clearSyncError: () => {},
};

export function useOfflineSyncStatus(): OfflineSyncStatusValue {
  return useContext(OfflineSyncContext) ?? NOOP_SYNC_STATUS;
}
