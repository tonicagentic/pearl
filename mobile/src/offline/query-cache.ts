import type { QueryClient, QueryKey } from "@tanstack/react-query";
import {
  currentStore,
  getLocal,
  listLocal,
  putLocal,
  removeLocal,
  transaction,
} from "./store";
import { hasPendingCore, replaceReference } from "./actions";

// Keep credentials, live sessions, billing and integration grants out of the replica.
const collections = new Set([
  "projects",
  "goals",
  "tasks",
  "notes",
  "wiki",
  "library",
  "quotes",
  "feed",
  "project-labels",
  "workbench-pins",
  "automations",
  "jobs",
  "profile",
  "memories",
  "skills",
  "capabilities",
  "custom-agents",
  "updates",
  "activity",
  "coder-preferences",
  "sandbox-preferences",
]);
const searchable = new Map([
  ["projects", "project"],
  ["goals", "goal"],
  ["tasks", "task"],
  ["notes", "note"],
  ["wiki", "wiki"],
]);
function persisted(key: QueryKey) {
  const name = String(key[0]);
  return collections.has(name) || /^finances?(?:-|$)/.test(name);
}
type Saved = { data: unknown; updatedAt: number };
type Row = {
  id: string;
  title?: string;
  name?: string;
  markdown?: string;
  description?: string;
  instructions?: string;
  notes?: string;
  updatedAt?: string;
};

function indexData(key: QueryKey, data: unknown) {
  const kind = searchable.get(String(key[0]));
  if (
    !kind ||
    !data ||
    key[1] === "trash" ||
    key[1] === "revisions" ||
    key[2] === "file"
  )
    return;
  const record = data as Record<string, unknown>;
  const rows: Row[] = Array.isArray(data)
    ? data
    : Array.isArray(record.issues) && kind === "task"
      ? record.issues
      : [(record[kind] ?? data) as Row];
  const prefix = `search:${kind}:`;
  if (key.length === 1) {
    const ids = new Set(rows.map((row) => row.id));
    for (const { key: old, value } of listLocal<Row>(prefix)) {
      if (ids.has(value.id)) continue;
      removeLocal(old);
      if (kind !== "wiki")
        removeLocal(`query:${JSON.stringify([key[0], value.id])}`);
    }
  }
  for (const row of rows) {
    if (!row?.id || ("deletedAt" in row && row.deletedAt)) continue;
    const title = row.title ?? row.name ?? "";
    const indexKey = prefix + row.id;
    const version = `version:${kind}:${row.id}`;
    const timestamp = row.updatedAt && Date.parse(row.updatedAt);
    const prior = getLocal<number>(version);
    // An activity receipt can advance a parent's token before a fresh
    // workspace arrives. Republishing its cached detail must not undo it.
    if (
      timestamp &&
      (kind === "goal" || kind === "project"
        ? prior === undefined || timestamp > prior
        : prior !== timestamp) &&
      !hasPendingCore(kind, row.id)
    ) {
      putLocal(version, timestamp);
    }
    // Never replace indexed document bodies with a list's truncated preview.
    const detail =
      row.markdown ?? row.description ?? row.instructions ?? row.notes;
    const old = getLocal<Row>(indexKey);
    if (
      old &&
      (detail == null || detail === old.description) &&
      old.title === title
    )
      continue;
    const body = detail ?? old?.description ?? "";
    putLocal(
      indexKey,
      { id: row.id, title, kind, description: body },
      `${title}\n${body}`,
    );
  }
}

export function attachEncryptedQueries(client: QueryClient) {
  const store = currentStore();
  if (!store) return;
  // Inactive query eviction must not turn saved details into empty forms after
  // the usual five minutes. Drop the entire client at the account boundary.
  for (const name of collections)
    client.setQueryDefaults([name], { gcTime: Infinity });
  for (const { key, value } of listLocal<Saved>("query:")) {
    const queryKey = JSON.parse(key.slice(6)) as QueryKey;
    if (currentStore() !== store) return;
    if (persisted(queryKey) && client.getQueryData(queryKey) === undefined) {
      client.setQueryData(queryKey, value.data, { updatedAt: value.updatedAt });
    }
  }
  client.getQueryCache().subscribe((event) => {
    if (currentStore() !== store) return;
    if (
      event.type === "removed" &&
      collections.has(String(event.query.queryKey[0]))
    ) {
      removeLocal(`query:${JSON.stringify(event.query.queryKey)}`);
      return;
    }
    if (event.type !== "updated" || event.action.type !== "success") return;
    const { queryKey, state } = event.query;
    if (!persisted(queryKey) || state.data === undefined) return;
    transaction(() => {
      putLocal(`query:${JSON.stringify(queryKey)}`, {
        data: state.data,
        updatedAt: state.dataUpdatedAt,
      });
      indexData(queryKey, state.data);
    });
  });
}

export function remapQueries(client: QueryClient, from: string, to: string) {
  putLocal(`alias:${from}`, to);
  for (const { queryKey, state } of client.getQueryCache().getAll()) {
    if (!persisted(queryKey) || state.data == null) continue;
    const key = replaceReference(queryKey, from, to);
    const moved = queryKey.includes(from);
    if (moved) {
      removeLocal(`query:${JSON.stringify(queryKey)}`);
      client.removeQueries({ queryKey, exact: true });
    }
    if (!moved && !JSON.stringify(state.data).includes(from)) continue;
    if (!moved || !client.getQueryData(key))
      client.setQueryData(key, replaceReference(state.data, from, to));
  }
}
