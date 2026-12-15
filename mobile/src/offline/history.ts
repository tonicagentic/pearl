import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import {
  displayTurns,
  type HistoryCursor,
  type HistoryPage,
  type HistoryRow as SharedHistoryRow,
  type TranscriptPage,
} from "../../../lib/chat/offline-history";
import type { SpokenTurn } from "../../../lib/chat/spoken-turns";
import type { WorkMode } from "../../../lib/work-mode";
import { chatWorkMode } from "../chat/work-mode";
import type { ChatListItem, ChatSearchHit } from "../chats-client";
import type { ProjectWorkspaceDto } from "../projects-client";
import { authedJson, authedVoid, HttpError } from "../http";
import { enqueueAction, queuedActions, registerAction } from "./actions";
import {
  currentStore, getLocal, hasStore, listLocal, putLocal, removeLocal,
  searchLocal, subscribeLocal, transaction,
} from "./store";

type HistoryRow = SharedHistoryRow & { workMode?: WorkMode };

const ROW = "history:row:";
const TEXT = "history:text:";
const VERSION = "history:version";
const entity = (id: string) => `history:${id}`;

function pendingIds() {
  return new Set(queuedActions().flatMap(({ op }) =>
    op.kind === "registered" && op.entity.startsWith("history:") ? [op.entity.slice(8)] : [],
  ));
}

function resolveProject(row: HistoryRow) {
  const id = row.projectId;
  if (!id?.startsWith("temp:")) return row;
  return { ...row, projectId: getLocal<string>(`alias:${id}`) ?? id };
}

function changed() {
  putLocal(VERSION, (getLocal<number>(VERSION) ?? 0) + 1);
}

/** Ignore notifications from unrelated workspace writes. */
export function subscribeHistory(listener: () => void) {
  let store = currentStore();
  let version = getLocal<number>(VERSION);
  return subscribeLocal(() => {
    const next = getLocal<number>(VERSION);
    if (store === currentStore() && next === version) return;
    store = currentStore();
    version = next;
    listener();
  });
}

function asListItem(row: HistoryRow): ChatListItem {
  return { ...resolveProject(row), workMode: chatWorkMode(row), presence: "idle", waitingForInput: false };
}

export function savedHistory(specialist: string | null = null): ChatListItem[] {
  return listLocal<HistoryRow>(ROW)
    .filter(({ value }) => !value.customAgentId && value.builtinSpecialistKey === specialist)
    .map(({ value }) => asListItem(value))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function readHistory(id: string) {
  const row = getLocal<HistoryRow>(ROW + id);
  const turns = row && getLocal<SpokenTurn[]>(TEXT + id);
  if (!row || !turns) return undefined;
  // Older cached pages can include both the original row and its eve import.
  // Other line ids may be page-relative, so never dedupe by text or position.
  const seen = new Set<string>();
  const unique = turns.filter((turn) => {
    if (!/^(?:quick|live):/.test(turn.id)) return true;
    if (seen.has(turn.id)) return false;
    seen.add(turn.id);
    return true;
  });
  return { row: resolveProject(row), turns: unique };
}

export function searchHistory(query: string, limit = 50): ChatSearchHit[] {
  const hits: ChatSearchHit[] = [];
  for (const key of searchLocal(TEXT, query, limit)) {
    const chat = readHistory(key.slice(TEXT.length));
    if (!chat) continue;
    const { row, turns } = chat;
    const needle = query.toLowerCase();
    const text = turns.find((turn) => turn.text.toLowerCase().includes(needle))?.text;
    const start = text ? Math.max(0, text.toLowerCase().indexOf(needle) - 36) : 0;
    hits.push({
      ...asListItem(row),
      projectId: row.projectId,
      snippet: text ? `${start ? "…" : ""}${text.slice(start, start + 120)}` : null,
    });
  }
  return hits;
}

/** A missing row with a pending operation is an optimistic deletion. */
export function reconcileHistory<T extends { id: string }>(rows: readonly T[]): T[] {
  const pending = pendingIds();
  return rows.flatMap((row) => {
    if (!pending.has(row.id)) return [row];
    const saved = getLocal<HistoryRow>(ROW + row.id);
    return saved ? [{ ...row, title: saved.title, projectId: resolveProject(saved).projectId }] : [];
  });
}

function save(row: HistoryRow, turns: SpokenTurn[]) {
  // Explicit allowlist: never serialize an ActiveChat, session, event or tool.
  const { id, title, updatedAt, projectId, mode, builtinSpecialistKey, customAgentId, revision } = row;
  putLocal(ROW + id, {
    id, title, updatedAt, projectId, mode, builtinSpecialistKey, customAgentId, revision,
    workMode: chatWorkMode(row),
  });
  putLocal(TEXT + id, turns, [title, ...turns.map((turn) => turn.text)].join("\n"));
}

/** A confirmed change is visible offline even before the next manifest poll. */
export function cacheHistoryWorkMode(id: string, workMode: WorkMode) {
  try {
    const row = getLocal<HistoryRow>(ROW + id);
    if (!row || row.workMode === workMode) return;
    putLocal(ROW + id, { ...row, workMode, revision: `mode:${workMode}` });
    changed();
  } catch {
    // A cache failure must not roll back a successful PATCH. Sync will retry.
  }
}

function erase(id: string) {
  removeLocal(ROW + id);
  removeLocal(TEXT + id);
}

async function backfill(signal: AbortSignal, ids?: string[]) {
  const scope = currentStore();
  if (!scope || signal.aborted) return;
  const cancelled = () => signal.aborted || scope !== currentStore();
  // Snapshot before the manifest request so a late response cannot undo a PATCH.
  const missing = new Map(ids
    ? ids.map((id) => [id, getLocal<HistoryRow>(ROW + id)?.revision] as const)
    : listLocal<HistoryRow>(ROW).map(({ value }) => [value.id, value.revision] as const));
  let cursor: string | null = null;
  do {
    const page: HistoryPage = await authedJson("/api/chats/history", {
      method: "POST", signal, json: { kind: "list", cursor, ids },
    });
    if (cancelled()) return;
    const prior = new Map<string, string | undefined>();
    const pending = pendingIds();
    const updates = page.chats.filter((row) => {
      const old = getLocal<HistoryRow>(ROW + row.id);
      const original = missing.get(row.id);
      missing.delete(row.id);
      if (original !== old?.revision || pending.has(row.id)) return false;
      prior.set(row.id, old?.revision);
      if (old?.revision !== row.revision) return true;
      // Upgrade an existing archive without downloading its transcript again.
      if (old.workMode !== chatWorkMode(row)) {
        putLocal(ROW + row.id, { ...old, workMode: chatWorkMode(row) });
        changed();
      }
      return false;
    });
    cursor = page.nextCursor;
    if (!updates.length) continue;

    // Don't replace a full transcript with an interrupted partial backfill.
    const lines = new Map(updates.map(({ id }) => [id, [] as SpokenTurn[]]));
    let after: HistoryCursor | null = null;
    do {
      const text: TranscriptPage = await authedJson("/api/chats/history", {
        method: "POST", signal, json: { kind: "text", ids: [...lines.keys()], cursor: after },
      });
      if (cancelled()) return;
      for (const chunk of text.chunks) {
        for (const turn of displayTurns(chunk.turns)) lines.get(chunk.id)?.push(turn);
      }
      after = text.nextCursor;
    } while (after);
    transaction(() => {
      const pending = pendingIds();
      for (const row of updates) {
        if (pending.has(row.id) ||
            getLocal<HistoryRow>(ROW + row.id)?.revision !== prior.get(row.id)) continue;
        save(row, lines.get(row.id)!);
      }
      changed();
    });
  } while (cursor);
  // Only a full manifest can prove a cached row was deleted.
  if (ids || !missing.size || cancelled()) return;
  transaction(() => {
    const pending = pendingIds();
    for (const [id, revision] of missing) {
      if (!pending.has(id) && getLocal<HistoryRow>(ROW + id)?.revision === revision) {
        erase(id);
      }
    }
    changed();
  });
}

export async function syncHistory(signal: AbortSignal): Promise<void> {
  await backfill(signal);
}

/** Also catch newly saved turns while the app stays in the foreground. */
export function refreshHistory(rows: readonly { id: string; updatedAt?: string }[], signal: AbortSignal) {
  if (!hasStore() || signal.aborted) return;
  const ids = rows.filter(({ id, updatedAt }) =>
    !updatedAt || getLocal<HistoryRow>(ROW + id)?.updatedAt !== updatedAt,
  ).map(({ id }) => id);
  if (ids.length) void backfill(signal, ids).catch(() => {
    // The next poll or foreground sync retries; live chat must not depend on it.
  });
}

type Edit =
  | { kind: "rename"; title: string }
  | { kind: "move"; projectId: string | null }
  | { kind: "delete" };

export function queueHistoryEdit(id: string, edit: Edit, fallback?: ChatListItem, client?: QueryClient) {
  return transaction(() => {
    const row = getLocal<HistoryRow>(ROW + id);
    const updatedAt = new Date().toISOString();
    if (edit.kind === "delete") {
      erase(id);
    } else if (row || fallback) {
      const previous = row ?? fallback!;
      save({
        id, updatedAt, revision: "",
        customAgentId: row?.customAgentId ?? null,
        builtinSpecialistKey: previous.builtinSpecialistKey ?? null,
        workMode: chatWorkMode(previous),
        mode: previous.mode ?? "quick",
        title: edit.kind === "rename" ? edit.title : previous.title,
        projectId: edit.kind === "move" ? edit.projectId : previous.projectId ?? null,
      }, getLocal<SpokenTurn[]>(TEXT + id) ?? []);
    }
    enqueueAction(`history:${edit.kind}`, entity(id), { id, ...edit });
    if (client) {
      const saved = getLocal<HistoryRow>(ROW + id);
      client.setQueriesData<ProjectWorkspaceDto>(
        { queryKey: ["projects"], predicate: (q) => q.queryKey.length === 2 },
        (ws) => {
          if (!ws?.chats) return ws;
          const existing = ws.chats.find((chat) => chat.id === id);
          const add = edit.kind === "move" && edit.projectId === ws.project.id;
          if (!existing && !add) return ws;
          const chats = ws.chats.filter((chat) => chat.id !== id);
          if (add || edit.kind === "rename") {
            const title = edit.kind === "rename" ? edit.title : saved?.title ?? existing?.title;
            if (title) chats.unshift({ id, title, updatedAt });
          }
          return { ...ws, chats };
        },
      );
      client.setQueryData<InfiniteData<{ chats: ChatListItem[] }>>(["jobs"], (data) =>
        data && { ...data, pages: data.pages.map((page) => ({
          ...page, chats: reconcileHistory(page.chats),
        })) },
      );
    }
    changed();
    return updatedAt;
  });
}

// All three operations set an absolute value or delete by ID, so replay is safe
// even if the prior response was lost after the server committed.
for (const kind of ["rename", "move", "delete"] as const) {
  registerAction<Edit & { id: string }>(`history:${kind}`, async (edit, _, client) => {
    try {
      await authedVoid(`/api/chats/${encodeURIComponent(edit.id)}`, edit.kind === "delete"
        ? { method: "DELETE" }
        : { method: "PATCH", json: edit.kind === "rename"
          ? { title: edit.title } : { projectId: edit.projectId } });
    } catch (error) {
      if (!(edit.kind === "delete" && error instanceof HttpError && error.status === 404)) throw error;
    }
    void client.invalidateQueries({ queryKey: ["jobs"] });
    void client.invalidateQueries({ queryKey: ["projects"] });
  });
}
