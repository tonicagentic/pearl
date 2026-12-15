import { onlineManager } from "@tanstack/react-query";
import { pathsMatchWorkspaceFile, sanitizeWorkspaceLookupPath } from "../../lib/design/chat-file-url";
import { authedFetch, authedJson, authedVoid } from "./http";
import { enqueueAction, hasPendingAction, registerAction } from "./offline/actions";
import { currentStore, getLocal, hasStore, putLocal, transaction } from "./offline/store";

export type ChatFileEntry = {
  readonly id: string;
  readonly path: string;
  readonly byteLength?: number;
  readonly version?: number;
};

type Copy = { content: string; version?: number; id?: string };
type Edit = { chatId: string; path: string; content: string };
const url = (id: string) => `/api/chats/${encodeURIComponent(id)}/files`;
const entity = (id: string, path: string) => `chat-file:${id}:${path}`;
const index = (id: string) => `chat-files:${id}`;
const inflight = new Map<string, Promise<readonly ChatFileEntry[]>>();
let scope: ReturnType<typeof currentStore>;

export function invalidateChatFileCaches(chatId?: string) {
  if (chatId) inflight.delete(chatId);
  else inflight.clear();
}

/** Coalesce concurrent preview cards, but never memoize an offline miss. */
export async function listChatFiles(chatId: string): Promise<readonly ChatFileEntry[]> {
  const store = currentStore();
  if (store !== scope) {
    scope = store;
    inflight.clear();
  }
  const local = () => getLocal<ChatFileEntry[]>(index(chatId)) ?? [];
  if (!onlineManager.isOnline()) return local();
  const existing = inflight.get(chatId);
  if (existing) return existing;
  const request = authedJson<{ files: ChatFileEntry[] }>(url(chatId)).then(({ files }) => {
    if (store !== currentStore()) return [];
    if (!store) return files;
    const pending = local().filter((row) => hasPendingAction(entity(chatId, row.path)));
    const rows = [...pending, ...files.filter((row) => !pending.some((item) => item.path === row.path))];
    putLocal(index(chatId), rows);
    return rows;
  }).catch(() => store === currentStore() ? local() : []);
  inflight.set(chatId, request);
  try {
    return await request;
  } finally {
    if (inflight.get(chatId) === request) inflight.delete(chatId);
  }
}

export async function fetchChatFileContent(chatId: string, path: string): Promise<string | null> {
  const store = currentStore();
  const files = await listChatFiles(chatId);
  if (store !== currentStore()) return null;
  const file = files.find((row) => row.path === path) ??
    files.find((row) => pathsMatchWorkspaceFile(row.path, path));
  const key = entity(chatId, file?.path ?? path);
  const cached = getLocal<Copy>(key);
  if (!file || !onlineManager.isOnline() || hasPendingAction(key) ||
    (file.version !== undefined && cached?.id === file.id && cached.version === file.version)) {
    return cached?.content ?? null;
  }
  try {
    const response = await authedFetch(`${url(chatId)}?fileId=${encodeURIComponent(file.id)}`);
    if (!response.ok) return null;
    const content = await response.text();
    if (store !== currentStore()) return null;
    if (store) {
      const latest = getLocal<Copy>(key);
      if (hasPendingAction(key) || latest?.content !== cached?.content) return latest?.content ?? null;
      putLocal(key, { content, version: file.version, id: file.id }, `${path} ${content}`);
    }
    return content;
  } catch {
    return store === currentStore() ? cached?.content ?? null : null;
  }
}

async function writeChatFile({ chatId, path, content }: Edit) {
  await authedVoid(url(chatId), { method: "PUT", json: { path, content } });
  invalidateChatFileCaches(chatId);
}
registerAction("chat-file.save", writeChatFile);

export async function saveChatFile(chatId: string, path: string, content: string) {
  const byteLength = new TextEncoder().encode(content).byteLength;
  if (!sanitizeWorkspaceLookupPath(path) || byteLength > 2 * 1024 * 1024) return false;
  const rows = getLocal<ChatFileEntry[]>(index(chatId)) ?? [];
  const old = rows.find((row) => row.path === path) ??
    rows.find((row) => pathsMatchWorkspaceFile(row.path, path));
  const edit = { chatId, path: old?.path ?? path, content };
  try {
    if (!hasStore()) await writeChatFile(edit);
    else transaction(() => {
      const key = entity(chatId, edit.path);
      enqueueAction("chat-file.save", key, edit);
      putLocal(key, { content }, `${path} ${content}`);
      putLocal(index(chatId), [
        { id: old?.id ?? key, path: edit.path, byteLength },
        ...rows.filter((row) => row.path !== edit.path),
      ]);
    });
    return true;
  } catch {
    return false;
  }
}
