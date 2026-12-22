import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { artifactsPrefix, isSafeScopedArtifactPathname } from "@/agent/lib/artifacts";
import { contentTypeForWorkspacePath } from "@/agent/lib/design-files";
import { getNote, updateNote } from "@/lib/db/project-notes";
import { isEditableFileName, MAX_EDITABLE_CHARS } from "./artifact-upload";
import { checkFileContent, FileEditError, type FileSnapshot, type FileTarget } from "./file-edit";

function checkArtifact(userId: string, pathname: string) {
  const prefix = artifactsPrefix({ principalType: "user", principalId: userId });
  if (!prefix || !isSafeScopedArtifactPathname(pathname, prefix) || !isEditableFileName(pathname)) {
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
  const result = await get(fileId, { access: "private", useCache: false });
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
    const blob = await put(target.fileId, content, {
      access: "private", addRandomSuffix: false, ifMatch: version,
      contentType: contentTypeForWorkspacePath(target.fileId),
    });
    return { content, version: blob.etag, updatedAt: new Date().toISOString() };
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) {
      throw new FileEditError("The file changed. Sync and reopen it before trying again.");
    }
    throw error;
  }
}
