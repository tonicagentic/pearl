import { MAX_EDITABLE_CHARS } from "./artifact-upload.ts";

export type FileTarget = { kind: "note" | "artifact"; fileId: string };
export type FileSnapshot = { content: string; version: string; updatedAt: string };

export class FileEditError extends Error {
  readonly status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

export function checkFileVersion(file: FileSnapshot, version: string, content?: string) {
  if (file.version !== version || (content !== undefined && file.content !== content)) {
    throw new FileEditError("The file changed. Sync and reopen it before trying again.");
  }
}

export function checkFileContent(kind: FileTarget["kind"], content: string) {
  const limit = kind === "note" ? 200_000 : MAX_EDITABLE_CHARS;
  if (content.length > limit) {
    throw new FileEditError(`Only the first ${limit.toLocaleString("en-US")} characters fit. Shorten the edit.`, 413);
  }
  if (content.includes("\0") || /[\p{Cs}]/u.test(content)) {
    throw new FileEditError("Only UTF-8 text is editable.", 415);
  }
}

/** Match literals, not regular expressions or replacement patterns. Never
 * guess which occurrence a request refers to, even for overlapping matches. */
export function applyFileEdits(
  original: string,
  edits: readonly { find: string; replace: string }[],
  kind: FileTarget["kind"],
) {
  let content = original;
  for (const edit of edits) {
    const index = content.indexOf(edit.find);
    if (index < 0 || index !== content.lastIndexOf(edit.find)) {
      throw new FileEditError("The passage is missing or ambiguous. Read the file and include unique surrounding text.");
    }
    content = content.slice(0, index) + edit.replace + content.slice(index + edit.find.length);
    checkFileContent(kind, content);
  }
  return content;
}
