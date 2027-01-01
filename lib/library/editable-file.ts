import { contentTypeForWorkspacePath } from "@/agent/lib/design-files";
import { getPrivateBlobIdentity } from "@/lib/blob/identity";
import { getNote, updateNote } from "@/lib/db/project-notes";
import { ArtifactConflict, artifactObjectPath, scopedArtifactPrefix, writeArtifact } from "./artifact-catalog";
import { isEditableFileName, MAX_EDITABLE_CHARS } from "./artifact-upload";
import { checkFileContent, FileEditError, type FileSnapshot, type FileTarget } from "./file-edit";

function checkArtifact(userId: string, pathname: string) {
  if (!scopedArtifactPrefix(userId, pathname) || !isEditableFileName(pathname)) {
    throw new FileEditError("This file is not editable.", 404);
  }
}

export async function readEditableFile(userId: string, target: FileTarget): Promise<FileSnapshot> {
  const { kind, fileId } = target;
  if (kind === "note") {
    const note = await getNote(userId, fileId);
    if (!note) throw new FileEditError("Document not found.", 404);
    return { content: note.markdown, version: note.updatedAt, updatedAt: note.updatedAt };
  }
  checkArtifact(userId, fileId);
  const object = await artifactObjectPath(userId, fileId);
  const result = object ? await getPrivateBlobIdentity(object) : null;
  if (result?.statusCode !== 200) throw new FileEditError("File not found.", 404);
  if (result.blob.size > MAX_EDITABLE_CHARS * 4) {
    await result.stream.cancel();
    throw new FileEditError("This file is too large to edit.", 413);
  }
  const bytes = await new Response(result.stream).arrayBuffer();
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new FileEditError("Only UTF-8 text is editable.", 415);
  }
  checkFileContent(kind, content);
  return { content, version: result.blob.etag, updatedAt: result.blob.uploadedAt.toISOString() };
}

export async function writeEditableFile(
  userId: string, target: FileTarget, content: string, version: string,
): Promise<FileSnapshot> {
  checkFileContent(target.kind, content);
  if (target.kind === "note") {
    const note = await updateNote(userId, target.fileId, { markdown: content }, Date.parse(version));
    if (!note) throw new FileEditError("Document not found.", 404);
    return { content, version: note.updatedAt, updatedAt: note.updatedAt };
  }
  checkArtifact(userId, target.fileId);
  try {
    const blob = await writeArtifact({
      userId, pathname: target.fileId, body: content, ifMatch: version,
      contentType: contentTypeForWorkspacePath(target.fileId),
    });
    return { content, version: blob.etag, updatedAt: new Date().toISOString() };
  } catch (error) {
    if (error instanceof ArtifactConflict) {
      throw new FileEditError("The file changed. Sync and reopen it before trying again.");
    }
    throw error;
  }
}
