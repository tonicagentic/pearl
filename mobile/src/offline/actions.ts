import * as Crypto from "expo-crypto";
import type { QueryClient } from "@tanstack/react-query";
import type { QueuedOfflineMutation } from "../offline-mutation-queue";
import type { ProjectUpdateDto } from "../updates-client";
import { getLocal, putLocal } from "./store";

export type RegisteredAction = {
  kind: "registered";
  action: string;
  entity: string;
  payload: unknown;
};
export type Replacement = {
  tempId: string;
  serverId: string;
  parentVersions?: ProjectUpdateDto["parentVersions"];
};
// Payloads are interpreted by a fixed local handler, never as arbitrary network requests.
type Handler<T> = (
  payload: T,
  mutationId: string,
  client: QueryClient,
) => Promise<void | Replacement>;
const handlers = new Map<string, Handler<never>>();

export function registerAction<T = any>(kind: string, handler: Handler<T>) {
  handlers.set(kind, handler);
}

export function queuedActions() {
  return getLocal<readonly QueuedOfflineMutation[]>("outbox") ?? [];
}

export function enqueueAction(kind: string, entity: string, payload: unknown) {
  if (!handlers.has(kind))
    throw new Error(`Unsupported offline action: ${kind}`);
  const queueId = Crypto.randomUUID();
  const item: QueuedOfflineMutation = {
    queueId,
    enqueuedAt: new Date().toISOString(),
    attempts: 0,
    op: { kind: "registered", action: kind, entity, payload },
  };
  putLocal("outbox", [...queuedActions(), item]);
  return queueId;
}

export function executeAction(
  op: RegisteredAction,
  id: string,
  client: QueryClient,
) {
  const handler = handlers.get(op.action);
  if (!handler) throw new Error("This change needs a newer version of Pearl.");
  return handler(op.payload as never, id, client);
}

export function hasPendingAction(entity: string) {
  return queuedActions().some(
    ({ op }) => op.kind === "registered" && op.entity === entity,
  );
}

export function hasPendingCore(family: string, id?: string) {
  return queuedActions().some(
    ({ op }) =>
      op.kind.startsWith(`${family}:`) &&
      (!id ||
        ("id" in op && op.id === id) ||
        ("tempId" in op && op.tempId === id)),
  );
}

export function actionEntity({ op }: QueuedOfflineMutation) {
  if (op.kind === "registered") return op.entity;
  return `${op.kind.split(":")[0]}:${"id" in op ? op.id : "tempId" in op ? op.tempId : ""}`;
}

/** Apply inside the acknowledgement transaction. Only follow a continuous
 * chain of our own writes; a different base must still conflict on replay. */
export function advanceActivityVersions(
  queue: QueuedOfflineMutation[],
  changes: NonNullable<Replacement["parentVersions"]>,
) {
  for (const { entity, before, after } of changes) {
    if (!/^(project|goal):/.test(entity) || !Number.isSafeInteger(before) ||
        !Number.isSafeInteger(after) || after <= before) continue;
    const key = `version:${entity}`;
    if (getLocal(key) === before) putLocal(key, after);
    queue = queue.map(item =>
      !item.failure && item.version === before && actionEntity(item) === entity
        ? { ...item, version: after }
        : item,
    );
  }
  return queue;
}

export function replaceReference<T>(value: T, from: string, to: string): T {
  return JSON.parse(
    JSON.stringify(value, (key, field) => {
      if (typeof field !== "string") return field;
      if (key === "entity" || key === "queryKey")
        return field.replaceAll(from, to);
      return field === from ? to : field;
    }),
  ) as T;
}
