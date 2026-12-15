import { onlineManager, type QueryClient } from "@tanstack/react-query";

import { enqueueAction, hasPendingCore, queuedActions, registerAction } from "./actions";
import { currentStore, getLocal, transaction } from "./store";

type Remap = { tempId: string; serverId: string };

/**
 * One ordered stream per record. The encrypted query subscriber persists
 * the optimistic result synchronously in the same transaction as the action.
 * An older acknowledgement must never undo a subsequent edit or deletion.
 */
export function manualResource<T, Input extends object, Result>(options: {
  key: readonly string[];
  core?: string;
  load: () => Promise<T>;
  optimistic: (current: T | undefined, input: Input) => T;
  request: (input: Input, pending?: T, retry?: boolean) => Promise<Result>;
  reconcile: (current: T | undefined, input: Input, result: Result, latest: boolean) => T;
  remap?: (input: Input, result: Result) => Remap | undefined;
  prepare?: (input: Input) => Input;
}) {
  const { key, core } = options;
  const kind = `settings:${key.join(":")}`;
  const entity = (input: Input) => "id" in input ? `${kind}:${input.id}` : kind;
  const pending = () => queuedActions().some(({ op }) =>
    op.kind === "registered" && op.action === kind,
  ) || Boolean(core && hasPendingCore(core));
  const cached = (client: QueryClient) => client.getQueryData<T>(key);

  function publish(client: QueryClient, data: T) {
    void client.cancelQueries({ queryKey: key, exact: true });
    client.setQueryData(key, data);
  }

  async function read({ client }: { client: QueryClient }): Promise<T> {
    if (pending() || !onlineManager.isOnline()) {
      const data = cached(client);
      if (data !== undefined) return data;
    }
    return options.load();
  }

  async function sync(signal: AbortSignal, client: QueryClient): Promise<T | undefined> {
    if (signal.aborted) return;
    if (pending()) return cached(client);
    const scope = currentStore();
    const before = client.getQueryState(key)?.dataUpdateCount;
    const data = await options.load();
    if (signal.aborted || scope !== currentStore() || pending() || before !== client.getQueryState(key)?.dataUpdateCount) return;
    client.setQueryData(key, data);
    return data;
  }

  async function write(client: QueryClient, change: Input): Promise<T> {
    const scope = currentStore();
    let input = options.prepare?.(change) ?? change;
    // A form can stay open while its local draft gets a permanent ID.
    if ("id" in input && typeof input.id === "string" && input.id.startsWith("temp:")) {
      const id = getLocal<string>(`alias:${input.id}`);
      if (id) input = { ...input, id };
    }
    // Persist before contacting the server, even when the radio is online:
    // losing a response or closing the app must not lose the mutation ID.
    if (!scope) {
      if (!onlineManager.isOnline()) throw new Error("Reconnect to save this change.");
      const result = await options.request(input);
      if (currentStore() !== scope) throw new Error("Account changed.");
      const data = options.reconcile(cached(client), input, result, true);
      publish(client, data);
      return data;
    }
    const optimistic = options.optimistic(cached(client), input);
    transaction(() => {
      enqueueAction(kind, entity(input), input);
      publish(client, optimistic);
    });
    return optimistic;
  }

  registerAction(kind, async (input: Input, mutationId, client) => {
    const scope = currentStore();
    const attempts = queuedActions().find((item) => item.queueId === mutationId)?.attempts ?? 0;
    const result = await options.request(input, cached(client), attempts > 1);
    if (scope !== currentStore()) return;
    const latest = !queuedActions().some(({ op, queueId }) =>
      op.kind === "registered" && op.entity === entity(input) && queueId !== mutationId,
    );
    const data = options.reconcile(cached(client), input, result, latest);
    publish(client, data);
    return options.remap?.(input, result);
  });

  return { read, write, sync, cached, pending };
}

/** Preserve local fields on intermediate acks but adopt server-only metadata. */
export function reconcileRow<T extends { readonly id: string }>(
  current: readonly T[] | undefined,
  id: string,
  result: T | null,
  latest: boolean,
): T[] {
  const rows = current ?? [];
  if (!result) return rows.filter((row) => row.id !== id);
  if (latest && !rows.some((row) => row.id === id)) return [result, ...rows];
  return rows.map((row) => {
    if (row.id !== id) return row;
    return latest ? result : { ...result, ...row, id: result.id };
  });
}

export function remapRow(
  { id }: { id: string },
  result: { id: string } | null,
) {
  if (result && id !== result.id) return { tempId: id, serverId: result.id };
}
