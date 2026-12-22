import { BlobNotFoundError, head } from "@vercel/blob";
import { and, eq, sql } from "drizzle-orm";
import { artifactsPrefix, isSafeScopedArtifactPathname } from "@/agent/lib/artifacts";
import type { FileFolderChange, FileFolders } from "@/lib/library/file-folders";
import { db } from "./client.ts";
import { fileFolder, filePlacement, projectNote } from "./schema.ts";

export class FileFolderError extends Error {
  readonly status: number;

  constructor(message: string, status = 404) {
    super(message);
    this.status = status;
  }
}

/** One snapshot: a concurrent move can't leave a placement pointing outside the tree. */
export async function listFileFolders(userId: string): Promise<FileFolders> {
  const result = await db.execute<FileFolders>(sql`
    SELECT
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'parentId', parent_id
      ) ORDER BY name, id) FROM file_folder WHERE user_id = ${userId}), '[]') AS folders,
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', coalesce(note_id, pathname), 'folderId', folder_id,
        'kind', CASE WHEN note_id IS NULL THEN 'artifact' ELSE 'note' END
      )) FROM file_placement WHERE user_id = ${userId}), '[]') AS placements
  `);
  return result.rows[0]!;
}

/** Blob deletion has no database FK; call after deleting the scoped object. */
export async function deleteArtifactPlacement(userId: string, pathname: string) {
  await db.delete(filePlacement).where(and(
    eq(filePlacement.userId, userId),
    eq(filePlacement.pathname, pathname),
  ));
}

async function moveFile(
  userId: string,
  { kind, id, parentId }: Extract<FileFolderChange, { action: "move" }>,
  lookup: typeof head,
) {
  if (kind === "artifact") {
    const prefix = artifactsPrefix({ principalType: "user", principalId: userId });
    if (!isSafeScopedArtifactPathname(id, prefix)) throw new FileFolderError("File not found.");
    if (!parentId) return deleteArtifactPlacement(userId, id);
    try {
      const blob = await lookup(id);
      if (blob.pathname !== id) throw new FileFolderError("File not found.");
    } catch (error) {
      if (error instanceof BlobNotFoundError) throw new FileFolderError("File not found.");
      throw error;
    }
    await db.insert(filePlacement).values({ userId, pathname: id, folderId: parentId })
      .onConflictDoUpdate({
        target: [filePlacement.userId, filePlacement.pathname],
        set: { folderId: parentId },
      });
    return;
  }

  const [owned] = await db.select({ id: projectNote.id }).from(projectNote)
    .where(and(eq(projectNote.userId, userId), eq(projectNote.id, id)));
  if (!owned) throw new FileFolderError("Document not found.");
  if (!parentId) {
    await db.delete(filePlacement).where(and(
      eq(filePlacement.userId, userId),
      eq(filePlacement.noteId, id),
    ));
    return;
  }
  await db.insert(filePlacement).values({ userId, noteId: id, folderId: parentId })
    .onConflictDoUpdate({
      target: [filePlacement.userId, filePlacement.noteId],
      set: { folderId: parentId },
    });
}

export async function changeFileFolders(
  userId: string,
  change: FileFolderChange,
  lookup: typeof head = head,
) {
  const { id } = change;
  const owned = and(eq(fileFolder.userId, userId), eq(fileFolder.id, id));
  try {
    if (change.action === "create") {
      // A lost acknowledgement must not duplicate a folder or undo a later rename.
      await db.insert(fileFolder).values({
        userId, id, name: change.name, parentId: change.parentId,
      }).onConflictDoNothing();
      return;
    }
    if (change.action === "remove") {
      // Idempotent even on retry. The child and placement FKs enforce emptiness.
      await db.delete(fileFolder).where(owned);
      return;
    }
    if (change.action === "move" && change.kind !== "folder") {
      return await moveFile(userId, change, lookup);
    }
    const patch = change.action === "rename"
      ? { name: change.name }
      : { parentId: change.parentId };
    const [updated] = await db.update(fileFolder).set(patch).where(owned)
      .returning({ id: fileFolder.id });
    if (!updated) throw new FileFolderError("Folder not found.");
  } catch (error) {
    const cause = (error instanceof Error && error.cause ? error.cause : error) as
      { code?: string; constraint?: string };
    if (cause?.constraint === "file_folder_cycle") {
      throw new FileFolderError("A folder cannot contain itself.", 409);
    }
    if (cause?.code === "23503") {
      if (change.action === "remove") throw new FileFolderError("Folder is not empty.", 409);
      throw new FileFolderError("Folder or document not found.");
    }
    throw error;
  }
}
