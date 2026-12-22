import { isEditableFileName, isNativeDocument } from "./artifact-types.ts";

export { isEditableFileName, isNativeDocument, isTextArtifactName } from "./artifact-types.ts";

export const MAX_EDITABLE_CHARS = 202_000;
export const MAX_ARTIFACT_BYTES = 25 * 1024 * 1024;
// Only the small outbox endpoint receives a request body with file bytes.
export const MAX_INLINE_ARTIFACT_BYTES = 3 * 1024 * 1024;

export function validUploadId(id: string) {
  return /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(id);
}

export function validArtifactName(name: string): boolean {
  return !!name && name === name.trim() && name.length <= 180 &&
    !/[/\\?%*:|"<>#\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name) &&
    (isEditableFileName(name) || isNativeDocument(name) || /\.(png|jpe?g|gif|webp)$/i.test(name)) &&
    (!name.startsWith(".") || /^\.env$/i.test(name));
}

export function uploadProblem(name: string, size: number): string | undefined {
  if (!validArtifactName(name)) return "Choose a PDF, Office document, image, text or code file with a valid name.";
  if (!Number.isSafeInteger(size) || size <= 0) return "Choose a nonempty file.";
  if (size > MAX_ARTIFACT_BYTES) return "Choose a file up to 25 MB.";
}

export function artifactDisplayName(relative: string): string {
  return relative.replace(/^uploads\/[a-f\d-]{36}\//i, "");
}
