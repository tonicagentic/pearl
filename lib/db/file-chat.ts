import { and, desc, eq, gt, isNotNull, isNull, lt } from "drizzle-orm";
import { buildHistoryImport } from "@/lib/chat/history-import";
import { decryptUserField, encryptUserField, getOrCreateUserDataKey } from "@/lib/crypto/user-envelope";
import { readEditableFile, writeEditableFile } from "@/lib/library/editable-file";
import { applyFileEdits, checkFileVersion, FileEditError, type FileTarget } from "@/lib/library/file-edit";
import { db } from "./client";
import { fileChatTurn as turn } from "./schema";

const expiry = () => new Date(Date.now() - 30 * 60_000);
const scope = (userId: string, file: FileTarget) => and(
  eq(turn.userId, userId), eq(turn.kind, file.kind), eq(turn.fileId, file.fileId),
);

export async function fileHistory(userId: string, file: FileTarget) {
  const [rows, key] = await Promise.all([
    db.select({
      id: turn.id, message: turn.message, reply: turn.reply,
      undone: turn.undone, edited: isNotNull(turn.resultVersion).mapWith(Boolean),
    }).from(turn).where(and(scope(userId, file), isNotNull(turn.reply)))
      .orderBy(desc(turn.createdAt)).limit(100),
    getOrCreateUserDataKey(userId),
  ]);
  const lastEdit = rows.find(row => row.edited && !row.undone);
  return rows.reverse().map(row => ({
    id: row.id, message: decryptUserField(row.message, key),
    reply: decryptUserField(row.reply!, key), undone: row.undone, canUndo: row === lastEdit,
  }));
}

export async function beginFileTurn(
  userId: string, file: FileTarget,
  input: { content: string; sessionId: string; message: string; selection?: string },
) {
  const current = await readEditableFile(userId, file);
  checkFileVersion(current, current.version, input.content);
  const key = await getOrCreateUserDataKey(userId);
  // Abandoned sessions cannot write. Do not keep their temporary drafts.
  await db.delete(turn).where(and(eq(turn.userId, userId), isNull(turn.reply), lt(turn.createdAt, expiry())));
  const [row] = await db.insert(turn).values({
    userId, kind: file.kind, fileId: file.fileId, sessionId: input.sessionId,
    message: encryptUserField(input.message, key),
    selection: input.selection ? encryptUserField(input.selection, key) : null,
    baseVersion: current.version,
  }).onConflictDoNothing().returning({ turnId: turn.id });
  if (!row) throw new FileEditError("This session has already been used.");
  return row;
}

// Neither the model nor client context gets to supply a path to the tool.
async function boundTurn(userId: string, sessionId: string, id: string) {
  const [row] = await db.select().from(turn).where(and(
    eq(turn.userId, userId), eq(turn.sessionId, sessionId), eq(turn.id, id),
    gt(turn.createdAt, expiry()), isNull(turn.reply),
  ));
  if (!row) throw new FileEditError("This file session is no longer active.");
  return row;
}

export async function fileTurnHistory(userId: string, sessionId: string, id: string) {
  const file = await boundTurn(userId, sessionId, id);
  const rows = await fileHistory(userId, file);
  return buildHistoryImport({
    importedIds: [], quick: [],
    spoken: rows.flatMap(row => [
      { id: `${row.id}:u`, role: "user" as const, text: row.message },
      { id: `${row.id}:a`, role: "assistant" as const, text: row.reply + (row.undone ? "\n[Edit undone]" : "") },
    ]),
  });
}

/** Stage edits against one version. The device commits only after a successful
 * reply and another check of the local buffer, so a cancelled turn is inert. */
export async function workOnFile(
  userId: string, sessionId: string, id: string,
  input: { offset: number; edits?: readonly { find: string; replace: string }[] },
) {
  const row = await boundTurn(userId, sessionId, id);
  const current = await readEditableFile(userId, row);
  checkFileVersion(current, row.baseVersion);
  const key = await getOrCreateUserDataKey(userId);
  const base = row.draft === null ? current.content : decryptUserField(row.draft, key);
  const text = applyFileEdits(base, input.edits ?? [], row.kind);
  if (base !== text) {
    const [updated] = await db.update(turn).set({
      draft: encryptUserField(text, key), revision: row.revision + 1,
    }).where(and(eq(turn.id, id), eq(turn.revision, row.revision), isNull(turn.reply)))
      .returning({ id: turn.id });
    if (!updated) throw new FileEditError("The draft changed. Read it again before editing.");
  }
  const end = Math.min(input.offset + 16_000, text.length);
  return {
    file: row.kind === "note" ? "Markdown document" : row.fileId.split("/").pop(),
    selectedText: row.selection ? decryptUserField(row.selection, key) : null,
    text: text.slice(input.offset, end), nextOffset: end < text.length ? end : null,
    changed: text !== current.content,
  };
}

export async function completeFileTurn(
  userId: string, file: FileTarget,
  input: { action: "finish" | "undo"; turnId: string; content: string; reply?: string },
) {
  const undo = input.action === "undo";
  const where = and(scope(userId, file), eq(turn.id, input.turnId));
  const [row] = await db.select().from(turn).where(where);
  if (!row) throw new FileEditError("Conversation not found.", 404);
  if (!undo && row.reply === null && row.createdAt < expiry()) throw new FileEditError("This file session expired.");
  if (undo && (!row.resultVersion || row.previous === null || row.undone)) {
    throw new FileEditError("There is no edit here to undo.");
  }
  const current = await readEditableFile(userId, file);
  if (!undo && row.reply !== null) {
    // The response may have been lost after a successful commit.
    if (row.resultVersion) checkFileVersion(current, row.resultVersion);
    return { turns: await fileHistory(userId, file), change: row.resultVersion ? current : undefined };
  }
  checkFileVersion(current, undo ? row.resultVersion! : row.baseVersion, input.content);
  const key = await getOrCreateUserDataKey(userId);
  const pending = undo ? row.previous : row.draft;
  const next = pending === null ? current.content : decryptUserField(pending, key);
  const change = next === current.content ? undefined :
    await writeEditableFile(userId, file, next, current.version);
  if (undo) {
    await db.update(turn).set({ undone: true, previous: null }).where(where);
    // A second Undo is valid only when this edit started exactly where the
    // preceding one finished. Human edits between turns break the chain.
    if (change) {
      const [prior] = await db.select({ id: turn.id, version: turn.resultVersion }).from(turn)
        .where(and(scope(userId, file), isNotNull(turn.resultVersion), eq(turn.undone, false)))
        .orderBy(desc(turn.createdAt)).limit(1);
      if (prior?.version === row.baseVersion) {
        await db.update(turn).set({ resultVersion: change.version }).where(eq(turn.id, prior.id));
      }
    }
  } else {
    await db.update(turn).set({
      reply: encryptUserField(input.reply!, key), selection: null, draft: null,
      previous: change ? encryptUserField(current.content, key) : null,
      resultVersion: change?.version ?? null,
    }).where(and(where, isNull(turn.reply)));
  }
  return { turns: await fileHistory(userId, file), change };
}
