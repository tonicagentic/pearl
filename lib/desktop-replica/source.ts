import { createHash } from "node:crypto";
import { get as getBlob } from "@vercel/blob";
import { eq, and, asc, gt, isNotNull, or } from "drizzle-orm";
import { isSafeScopedArtifactPathname } from "@/agent/lib/artifacts";
import { db } from "@/lib/db/client";
import { agentAttachment, chat as chatTable } from "@/lib/db/schema";
import { catalogArtifact, scopedArtifactPrefix } from "@/lib/library/artifact-catalog";

type JsonRecord = Record<string, unknown>;
export type DesktopBlob = { id: string; revision: string; size: number; digest: string };
export type DesktopAvailability = "onlineOnly" | "retryable" | "missingSource";
export type DesktopRecord = {
  id: string; kind: string; revision: string;
  payload: JsonRecord; title?: string; text?: string; blobs?: DesktopBlob[];
  availability?: DesktopAvailability;
};
export type Scope = { accountId: string; authMode: string; headers: Headers };
export type BlobCheckpoint = { etag: string; entry: DesktopBlob };

const fileLimit = 64 * 1024 * 1024;
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const text = (value: unknown) => typeof value === "string" ? value : undefined;

function request(scope: Scope, query?: Record<string, string>) {
  const url = new URL("https://desktop-replica.invalid/");
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
  return new Request(url, { headers: scope.headers });
}

async function json(response: Response): Promise<JsonRecord> {
  if (!response.ok) throw new Error(`Account content provider returned HTTP ${response.status}`);
  return await response.json() as JsonRecord;
}

function rows(value: unknown): JsonRecord[] {
  if (!Array.isArray(value)) throw new Error("Missing account content");
  return value;
}

export function record(
  kind: string, id: string, payload: JsonRecord, title?: string, search?: string, blobs?: DesktopBlob[],
  availability?: DesktopAvailability,
): DesktopRecord {
  return {
    kind, id, revision: hash(JSON.stringify(availability ? [payload, blobs, availability] : [payload, blobs])),
    payload, title, text: search, blobs, ...(availability ? { availability } : {}),
  };
}

export function desktopArtifactPrefix(scope: Scope, pathname: string): string | null {
  return scopedArtifactPrefix(scope.accountId, pathname);
}

/** Call only with a Blob URL from an owner-scoped attachment row. */
export function desktopAttachmentUrl(scope: Scope, stored: string | null): string | null {
  if (!stored || /[\p{Cc}\\]/u.test(stored)) return null;
  const url = URL.parse(stored);
  if (!url || url.protocol !== "https:" || !url.hostname.endsWith(".private.blob.vercel-storage.com") ||
      url.port || url.search || url.hash || url.username || url.password) return null;
  const prefix = `/attachments/${encodeURIComponent(scope.accountId)}/`;
  if (!isSafeScopedArtifactPathname(url.pathname, prefix)) return null;
  return url.href;
}

async function desktopFilePath(scope: Scope, id: string, revision?: string): Promise<string | null> {
  if (id.startsWith("file:")) {
    const pathname = id.slice(5);
    if (!desktopArtifactPrefix(scope, pathname)) return null;
    const row = await catalogArtifact(scope.accountId, pathname);
    if (!row) return pathname; // v1 client may still hold a legacy checkpoint
    return row.state === "available" && (!revision || revision === row.digest) ? row.objectPath : null;
  }
  if (!id.startsWith("attachment:")) return null;
  const [row] = await db.select({ blobUrl: agentAttachment.blobUrl, state: agentAttachment.desktopBlobState,
    digest: agentAttachment.desktopBlobDigest }).from(agentAttachment)
    .where(and(eq(agentAttachment.id, id.slice(11)), eq(agentAttachment.userId, scope.accountId))).limit(1);
  if (!row || row.state && (row.state !== "available" || revision && revision !== row.digest)) return null;
  return desktopAttachmentUrl(scope, row.blobUrl);
}

async function desktopFileData(pathname: string, etag?: string): Promise<Response | null> {
  const data = await getBlob(pathname, { access: "private", useCache: false, ifNoneMatch: etag });
  if (data?.statusCode === 304 && data.blob.etag === etag) return new Response(null, { status: 304 });
  if (!data || data.statusCode !== 200 || !data.stream) return null;
  return new Response(data.stream, { headers: { "content-length": String(data.blob.size),
    etag: data.blob.etag, "content-type": data.blob.contentType || "application/octet-stream" } });
}

export async function desktopBlob(scope: Scope, id: string, revision?: string, cached?: BlobCheckpoint): Promise<{
  entry: DesktopBlob; bytes?: Uint8Array; etag?: string;
} | null> {
  const pathname = await desktopFilePath(scope, id, revision);
  if (!pathname) return null;
  const result = await readDesktopBlob(pathname, id, revision, cached);
  if (revision && result && await desktopFilePath(scope, id, revision) !== pathname) return null;
  return result;
}

async function readDesktopBlob(pathname: string, id: string, revision?: string, cached?: BlobCheckpoint): Promise<{
  entry: DesktopBlob; bytes?: Uint8Array; etag?: string;
} | null> {
  const response = await desktopFileData(pathname, revision === undefined ? cached?.etag : undefined);
  if (response?.status === 304 && cached) return cached;
  if (!response?.body) return null;
  const reader = response.body.getReader();
  const sha = createHash("sha256");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > fileLimit) return null;
      sha.update(value);
      if (revision !== undefined) chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
  const digest = sha.digest("hex");
  const entry = { id, revision: digest, size, digest };
  if (revision === undefined) return { entry, etag: response.headers.get("etag") ?? undefined };
  if (revision !== digest) return null;
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return { entry, bytes };
}

/** Reuse the web authorization boundary and DTOs when materializing documents. */
export async function readDesktopContent(
  scope: Scope, cached: ReadonlyMap<string, BlobCheckpoint>, remember: (checkpoint: BlobCheckpoint) => void,
): Promise<DesktopRecord[]> {
  const [
    { GET: listProjects }, { GET: projectDetail }, { GET: listNotes }, { GET: noteDetail },
    { GET: listArtifacts }, { GET: configCode }, { GET: projectFile },
    { getChatForUser, getChatHistoryPageForUser, listChatsPageByUser }, { readChatArchive }, { desktopMemoryRecords },
  ] = await Promise.all([
    import("@/app/api/projects/route"), import("@/app/api/projects/[id]/route"),
    import("@/app/api/notes/route"), import("@/app/api/notes/[id]/route"),
    import("@/app/api/artifacts/route"), import("@/app/api/projects/[id]/code/route"),
    import("@/app/api/projects/[id]/files/[artifactId]/route"),
    import("@/lib/db/queries"), import("@/lib/db/chat-archive"), import("./memory"),
  ]);
  async function describeBlob(id: string) {
    const blob = await desktopBlob(scope, id, undefined, cached.get(id));
    if (blob?.etag) remember({ entry: blob.entry, etag: blob.etag });
    return blob ? [blob.entry] : undefined;
  }
  const [memory, projects, notes, artifacts, attachments] = await Promise.all([
    desktopMemoryRecords(scope),
    listProjects(request(scope)).then(json),
    listNotes(request(scope)).then(json),
    listArtifacts(request(scope)).then(json),
    db.select({ id: agentAttachment.id, name: agentAttachment.name, mediaType: agentAttachment.mediaType,
      size: agentAttachment.byteLength, stored: agentAttachment.blobUrl, createdAt: agentAttachment.createdAt })
      .from(agentAttachment).where(eq(agentAttachment.userId, scope.accountId)),
  ]);
  const result: DesktopRecord[] = memory;
  for (const row of rows(projects.projects)) {
    const id = text(row.id);
    if (!id) throw new Error("Missing project ID");
    const context = { params: Promise.resolve({ id }) };
    const [workspace, code] = await Promise.all([
      projectDetail(request(scope), context).then(json),
      configCode(request(scope), context).then(json),
    ]);
    result.push(record("project", id, row, text(row.name), text(row.instructions)));
    const { issues, goals, links, updates } = workspace;
    result.push(record("project-workspace", id, workspace, text(row.name),
      JSON.stringify({ issues, goals, links, updates })));
    result.push(record("project-code", id, code));
    for (const artifact of rows(workspace.artifacts)) {
      const artifactId = text(artifact.id);
      const pathname = text(artifact.pathname);
      if (!artifactId || !pathname || !/\.(md|markdown)$/i.test(pathname)) continue;
      const response = await projectFile(request(scope), { params: Promise.resolve({ id, artifactId }) });
      if (response.status === 404) continue;
      const content = await json(response);
      result.push(record("project-file", `${id}:${artifactId}`, { ...content, projectId: id },
        text(content.title), text(content.content)));
    }
  }
  for (const row of rows(notes.notes)) {
    const id = text(row.id);
    if (!id) throw new Error("Missing note ID");
    const envelope = await noteDetail(request(scope), { params: Promise.resolve({ id }) }).then(json);
    const note = { ...row, ...(envelope.note as JsonRecord) };
    result.push(record("note", id, note, text(note.title), text(note.markdown)));
  }
  const seenChats = new Set<string>();
  async function addChat<T extends { id: string; title: string; projectId?: string | null; lastMessagePreview?: string | null }>(
    row: T, historyVisible: boolean,
  ) {
    if (seenChats.has(row.id)) return;
    seenChats.add(row.id);
    const chat = await getChatForUser(row.id, scope.accountId);
    if (!chat) return;
    result.push(record("chat", row.id, { ...row, historyVisible, presence: "idle", waitingForInput: false },
      row.title, row.lastMessagePreview ?? undefined));
    // Offline transcripts do not carry the writer or session continuation token.
    const { session, ...transcript } = chat;
    result.push(record("chat-detail", row.id, {
      ...transcript,
      ...(session ? { session: { sessionId: session.sessionId, streamIndex: session.streamIndex } } : {}),
    }, row.title, JSON.stringify(chat.events)));
    let before: number | undefined;
    do {
      const page = await readChatArchive(scope.accountId, row.id, before);
      result.push(record("chat-archive", `${row.id}:${before ?? "head"}`, { ...page, chatId: row.id, projectId: row.projectId },
        row.title, JSON.stringify(page.entries)));
      const next = page.nextBefore ?? undefined;
      if (next != null && before != null && next >= before) throw new Error("Invalid archive checkpoint");
      before = next;
    } while (before != null);
    let eventBefore = chat.hydratedFromIndex;
    while (eventBefore > 0) {
      const events = await getChatHistoryPageForUser(row.id, scope.accountId, eventBefore);
      if (!events) break;
      result.push(record("chat-events", `${row.id}:${eventBefore}`, { ...events, chatId: row.id, projectId: row.projectId }));
      if (events.nextBeforeIndex == null || !events.hasOlder) break;
      if (events.nextBeforeIndex >= eventBefore) throw new Error("Invalid event checkpoint");
      eventBefore = events.nextBeforeIndex;
    }
  }
  let cursor: string | null = null;
  do {
    const page = await listChatsPageByUser(scope.accountId, cursor);
    for (const row of page.items) await addChat(row, true);
    cursor = page.nextCursor;
  } while (cursor);
  // The home history API intentionally excludes these visible conversations.
  let after = "";
  for (;;) {
    const extra = await db.select({
      id: chatTable.id, title: chatTable.title, projectId: chatTable.projectId, updatedAt: chatTable.updatedAt,
      remoteAgentId: chatTable.remoteAgentId, builtinSpecialistKey: chatTable.builtinSpecialistKey,
    }).from(chatTable).where(and(eq(chatTable.userId, scope.accountId), eq(chatTable.automationHidden, false),
      gt(chatTable.id, after), or(isNotNull(chatTable.customAgentId), isNotNull(chatTable.builtinSpecialistKey))))
      .orderBy(asc(chatTable.id)).limit(64);
    for (const row of extra) await addChat({ ...row, updatedAt: row.updatedAt.toISOString() }, false);
    if (extra.length < 64) break;
    after = extra.at(-1)!.id;
  }
  for (const item of rows(artifacts.artifacts)) {
    const id = text(item.pathname);
    if (!id) throw new Error("Missing artifact pathname");
    const blobs = typeof item.size === "number" && item.size > fileLimit ? undefined : await describeBlob(`file:${id}`);
    result.push(record("file", id, { ...item, name: item.basename }, text(item.basename), undefined,
      blobs));
  }
  for (const { stored, ...item } of attachments) {
    const blobs = stored && item.size <= fileLimit ? await describeBlob(`attachment:${item.id}`) : undefined;
    result.push(record("attachment", item.id, item, item.name, undefined, blobs));
  }
  return result;
}
