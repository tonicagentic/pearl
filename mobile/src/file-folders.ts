import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
  validFolderName,
  type FileFolderChange,
  type FileFolders,
  type FileKind,
} from "../../lib/library/file-folders";
import { authedJson } from "./http";
import { enqueueAction, queuedActions, registerAction } from "./offline/actions";
import { currentStore, getLocal, subscribeLocal } from "./offline/store";

const endpoint = "/api/file-folders";
const action = "file-folders.change";
// The library namespace participates in encrypted query hydration and remapping.
export const fileFoldersQuery = {
  queryKey: ["library", "folders"] as const,
  staleTime: 0,
  queryFn: ({ signal }: { signal: AbortSignal }) => authedJson<FileFolders>(endpoint, { signal }),
};

async function send(client: QueryClient, change: FileFolderChange) {
  const store = currentStore();
  const data = await authedJson<FileFolders>(endpoint, { method: "POST", json: change });
  if (store !== currentStore()) return;
  await client.cancelQueries({ queryKey: fileFoldersQuery.queryKey });
  if (store === currentStore()) client.setQueryData(fileFoldersQuery.queryKey, data);
}

registerAction<FileFolderChange>(action, (change, _, client) => send(client, change));

function resolveId(id: string) {
  return id.startsWith("temp:") ? getLocal<string>(`alias:${id}`) ?? id : id;
}

/** Keep the server snapshot separate from pending writes, so a refresh or an
 * earlier receipt never overwrites newer edits. The outbox rewrites payload.id
 * on both note creation and upload acknowledgement, including after restart. */
function pendingChanges() {
  const changes: FileFolderChange[] = [];
  const deletes: string[] = [];
  for (const { op, failure } of queuedActions()) {
    if (failure) continue;
    if (op.kind === "registered" && op.action === action) {
      changes.push(op.payload as FileFolderChange);
    } else if (op.kind === "note:delete") {
      deletes.push(op.id);
      changes.push({ action: "move", kind: "note", id: op.id, parentId: null });
    } else if (op.kind === "registered" && op.action === "artifact.delete") {
      const { pathname } = op.payload as { pathname: string };
      deletes.push(pathname);
      changes.push({ action: "move", kind: "artifact", id: pathname, parentId: null });
    }
  }
  return { changes, deletes };
}

const snapshot = () => JSON.stringify(pendingChanges());

function project(data: FileFolders | undefined, pending: FileFolderChange[]) {
  const folders = new Map(data?.folders.map((folder) => [folder.id, folder]));
  const placements = new Map(data?.placements.map((p) => [`${p.kind}:${p.id}`, p.folderId]));

  function apply(change: FileFolderChange) {
    const { id } = change;
    if ("name" in change && !validFolderName(change.name)) return "Enter a name of 1–255 characters.";
    if ("parentId" in change && change.parentId !== null && !folders.has(change.parentId)) {
      return "Destination folder not found.";
    }
    if (change.action === "create") {
      if (!folders.has(id)) folders.set(id, { id, name: change.name, parentId: change.parentId });
      return;
    }
    if (change.action === "move" && change.kind !== "folder") {
      const key = `${change.kind}:${id}`;
      if (change.parentId === null) placements.delete(key);
      else placements.set(key, change.parentId);
      return;
    }
    const folder = folders.get(id);
    if (!folder) return "Folder not found.";
    if (change.action === "rename") {
      folders.set(id, { ...folder, name: change.name });
    } else if (change.action === "remove") {
      if ([...folders.values()].some((row) => row.parentId === id) ||
          [...placements.values()].includes(id)) return "Folder is not empty.";
      folders.delete(id);
    } else {
      for (let parent = change.parentId; parent !== null; parent = folders.get(parent)?.parentId ?? null) {
        if (parent === id) return "A folder cannot contain itself.";
      }
      folders.set(id, { ...folder, parentId: change.parentId });
    }
  }

  // A concurrent server edit can invalidate a queued operation. Never render
  // invalid edges; replay surfaces conflicts through the existing sync UI.
  for (const change of pending) apply(change);
  return {
    apply,
    folders: [...folders.values()] as FileFolders["folders"],
    folderFor: (kind: FileKind, id: string) => placements.get(`${kind}:${resolveId(id)}`) ?? null,
  };
}

export function useFileFolders() {
  const client = useQueryClient();
  const store = currentStore();
  const query = useQuery(fileFoldersQuery);
  const raw = useSyncExternalStore(subscribeLocal, snapshot, () => '{"changes":[],"deletes":[]}');
  const pending = useMemo(() => JSON.parse(raw) as ReturnType<typeof pendingChanges>, [raw]);
  const model = useMemo(() => project(query.data, pending.changes), [query.data, pending]);
  // Note and upload deletion receipts don't include a folder snapshot. Refresh
  // after acknowledgement so a stale placement cannot block empty-folder deletion.
  const previousDeletes = useRef(pending.deletes);
  useEffect(() => {
    if (previousDeletes.current.some((id) => !pending.deletes.includes(id))) {
      void client.invalidateQueries({ queryKey: fileFoldersQuery.queryKey });
    }
    previousDeletes.current = pending.deletes;
  }, [client, pending.deletes]);

  async function submit(change: FileFolderChange) {
    if (store !== currentStore()) throw new Error("Unlock this workspace before saving.");
    // Re-read on each call: callers can create a folder and file a document
    // into it before React has rendered the first change.
    const current = project(client.getQueryData<FileFolders>(fileFoldersQuery.queryKey), pendingChanges().changes);
    const error = current.apply(change);
    if (error) throw new Error(error);
    if (!store) return send(client, change);
    // One FIFO entity: a deferred parent creation must block child writes.
    enqueueAction(action, "file-folders", change);
  }

  return {
    folders: model.folders,
    folderFor: model.folderFor,
    async create(name: string, parentId: string | null) {
      const id = randomUUID();
      await submit({ action: "create", id, name: name.trim(), parentId });
      return id;
    },
    rename: (id: string, name: string) => submit({ action: "rename", id, name: name.trim() }),
    move: (kind: FileKind | "folder", id: string, parentId: string | null) =>
      submit({ action: "move", kind, id: resolveId(id), parentId }),
    remove: (id: string) => submit({ action: "remove", id }),
    refetch: query.refetch,
    isLoading: query.isLoading,
    error: query.error,
  };
}
