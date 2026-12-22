import type { QueryClient } from "@tanstack/react-query";
import { createTempId } from "../offline-mutation-queue";
import { authedVoid, HttpError } from "../http";
import { queryKeys as keys } from "../query-client";
import {
  createWikiPage, deleteWikiPage, fetchWikiPage, restoreWikiPageFromTrash, restoreWikiRevision,
  type WikiPageDto, type WikiPageKind, type WikiPageMetaDto, type WikiRevisionDto,
} from "../wiki-client";
import { enqueueAction, hasPendingCore, registerAction } from "./actions";
import { currentStore, hasStore, transaction } from "./store";
import { reconcile } from "./workspace-cache";

export function cacheWikiPage(client: QueryClient, page: WikiPageDto) {
  const { markdown: _markdown, ...meta } = page;
  client.setQueryData(keys.wikiPage(page.id), page);
  client.setQueryData<WikiPageMetaDto[]>(page.deletedAt ? keys.wikiTrash : keys.wiki,
    (rows) => reconcile(rows ?? [], page.id, meta));
}

registerAction<{ id: string; parentId: string | null; pageKind?: WikiPageKind; title?: string }>("wiki:create", async ({ id, parentId, pageKind, title }, mutationId) => {
  const page = await createWikiPage({ parentId, pageKind: pageKind ?? "page", title: title ?? "Untitled", markdown: "", mutationId });
  return { tempId: id, serverId: page.id };
});

export async function newPage(
  client: QueryClient,
  parentId: string | null,
  pageKind: WikiPageKind = "page",
  title = "Untitled",
) {
  if (!hasStore()) {
    const page = await createWikiPage({ parentId, pageKind, title });
    cacheWikiPage(client, page);
    return page;
  }
  const now = new Date().toISOString();
  const pages = client.getQueryData<WikiPageMetaDto[]>(keys.wiki) ?? [];
  const page: WikiPageDto = {
    id: createTempId(), parentId, title, markdown: "", version: 1,
    pageKind,
    sortIndex: pages.filter((p) => p.parentId === parentId).length,
    deletedAt: null, createdAt: now, updatedAt: now,
  };
  transaction(() => {
    enqueueAction("wiki:create", "wiki-tree", { id: page.id, parentId, pageKind, title });
    cacheWikiPage(client, page);
  });
  return page;
}

type TrashChange = { id: string; restore: boolean };
async function sendTrash({ id, restore }: TrashChange) {
  const store = currentStore();
  try {
    if (restore) return await restoreWikiPageFromTrash(id);
    await deleteWikiPage(id);
  } catch (cause) {
    if (!(cause instanceof HttpError) || cause.status !== 404 || store !== currentStore()) throw cause;
    // A retry after a lost response may already be in the requested state.
    if (restore) return fetchWikiPage(id);
  }
}

registerAction<TrashChange>("wiki:trash", async (input, _mutationId, client) => {
  const store = currentStore();
  const page = await sendTrash(input);
  if (page && currentStore() === store && !client.getQueryData(keys.wikiPage(page.id))) {
    client.setQueryData(keys.wikiPage(page.id), page);
  }
});

/** Match the server's subtree delete and same-batch restore. An independently
 * deleted descendant stays in trash; an orphan restored alone becomes a root. */
export async function setPageTrash(client: QueryClient, id: string, restore: boolean) {
  const from = restore ? keys.wikiTrash : keys.wiki;
  const to = restore ? keys.wiki : keys.wikiTrash;
  const rows = client.getQueryData<WikiPageMetaDto[]>(from) ?? [];
  const target = client.getQueryData<WikiPageMetaDto[]>(to) ?? [];
  const root = rows.find((p) => p.id === id) ?? client.getQueryData<WikiPageDto>(keys.wikiPage(id));
  if (!root) throw new Error("Reconnect to load this page.");
  if (!hasStore()) {
    const page = await sendTrash({ id, restore });
    if (page) cacheWikiPage(client, page);
    await client.invalidateQueries({ queryKey: keys.wiki });
    return;
  }
  const children = new Map<string, WikiPageMetaDto[]>();
  for (const row of rows) {
    if (!row.parentId || (restore && row.deletedAt !== root.deletedAt)) continue;
    const list = children.get(row.parentId) ?? [];
    list.push(row);
    children.set(row.parentId, list);
  }
  const ids = new Set([id]);
  for (const parent of ids) {
    for (const child of children.get(parent) ?? []) ids.add(child.id);
  }
  const now = new Date().toISOString();
  transaction(() => {
    enqueueAction("wiki:trash", "wiki-tree", { id, restore });
    const moved = [root, ...rows.filter((row) => row.id !== id && ids.has(row.id))].map((row) => {
      const parentId = restore && row.id === id && !target.some((p) => p.id === row.parentId) ? null : row.parentId;
      const patch = { parentId, deletedAt: restore ? null : now, updatedAt: now };
      client.setQueryData<WikiPageDto>(keys.wikiPage(row.id), (page) => page && { ...page, ...patch });
      return { ...row, ...patch };
    });
    client.setQueryData(from, rows.filter((row) => !ids.has(row.id)));
    client.setQueryData(to, [...moved, ...target.filter((row) => !ids.has(row.id))]);
  });
}

type RevisionChange = {
  id: string;
  revisionId: string;
  expectedVersion: number;
  precedingSave?: { title: string; markdown: string };
};

registerAction<RevisionChange>("wiki:revision", async ({ id, revisionId, expectedVersion, precedingSave }, _mutationId, client) => {
  const store = currentStore();
  // Saves can coalesce server-side, so a queued save does not necessarily
  // advance the version. Only adopt its version if the contents still match.
  if (precedingSave) {
    const latest = await fetchWikiPage(id);
    if (currentStore() !== store) return;
    if (latest.title === precedingSave.title && latest.markdown === precedingSave.markdown) {
      expectedVersion = latest.version;
    }
  }
  const page = await restoreWikiRevision(id, revisionId, expectedVersion);
  if (currentStore() !== store) return;
  const current = client.getQueryData<WikiPageDto>(keys.wikiPage(id));
  if (current && !hasPendingCore("wiki", id) && current.title === page.title && current.markdown === page.markdown) {
    cacheWikiPage(client, { ...current, version: page.version, updatedAt: page.updatedAt });
  }
  void client.invalidateQueries({ queryKey: keys.wikiRevisions(id) });
});

export async function restoreRevision(client: QueryClient, id: string, revision: WikiRevisionDto) {
  const page = client.getQueryData<WikiPageDto>(keys.wikiPage(id));
  if (!page || revision.pageId !== id || typeof revision.markdown !== "string") {
    throw new Error("Reconnect to load this revision.");
  }
  if (revision.title === page.title && revision.markdown === page.markdown) return page;
  if (!hasStore()) {
    const restored = await restoreWikiRevision(id, revision.id, page.version);
    cacheWikiPage(client, restored);
    return restored;
  }
  const restored = {
    ...page, title: revision.title, markdown: revision.markdown,
    version: page.version + 1, updatedAt: new Date().toISOString(),
  };
  transaction(() => {
    enqueueAction("wiki:revision", `wiki:${id}`, {
      id, revisionId: revision.id, expectedVersion: page.version,
      precedingSave: hasPendingCore("wiki", id) ? { title: page.title, markdown: page.markdown } : undefined,
    } satisfies RevisionChange);
    cacheWikiPage(client, restored);
  });
  return restored;
}

type Move = { id: string; parentId: string | null; sortIndex: number };
const sendMove = ({ id, parentId, sortIndex }: Move) =>
  authedVoid(`/api/wiki/${encodeURIComponent(id)}/move`, { method: "POST", json: { parentId, sortIndex } });
registerAction("wiki:move", sendMove);

export function parentChoices(rows: readonly WikiPageMetaDto[], id: string) {
  const parents = new Map(rows.map((row) => [row.id, row.parentId]));
  return rows.filter((candidate) => {
    let cursor: string | null = candidate.id;
    const seen = new Set([id]);
    while (cursor) {
      if (seen.has(cursor)) return false;
      seen.add(cursor);
      cursor = parents.get(cursor) ?? null;
    }
    return true;
  });
}

export async function movePage(client: QueryClient, id: string, parentId: string | null) {
  const rows = client.getQueryData<WikiPageMetaDto[]>(keys.wiki) ?? [];
  const page = client.getQueryData<WikiPageDto>(keys.wikiPage(id));
  if (!page || page.deletedAt) throw new Error("Page unavailable.");
  if (parentId && !parentChoices(rows, id).some((row) => row.id === parentId)) {
    throw new Error("Choose another parent page.");
  }
  const sortIndex = rows.reduce((n, row) => row.parentId === parentId ? Math.max(n, row.sortIndex + 1) : n, 0);
  const input = { id, parentId, sortIndex };
  if (!hasStore()) {
    await sendMove(input);
    await client.invalidateQueries({ queryKey: keys.wiki });
    return;
  }
  transaction(() => {
    enqueueAction("wiki:move", "wiki-tree", input);
    cacheWikiPage(client, { ...page, parentId, sortIndex, updatedAt: new Date().toISOString() });
  });
}
