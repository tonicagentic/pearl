import { previewKindForPath } from "../design/preview-kind.ts";

const OFFICE_MIME = {
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export function officeMimeType(path: string): string | undefined {
  const ext = /\.(docx?|xlsx?|pptx?)$/i.exec(path)?.[1]?.toLowerCase();
  return ext ? OFFICE_MIME[ext as keyof typeof OFFICE_MIME] : undefined;
}

export function isNativeDocument(path: string) {
  return /\.pdf$/i.test(path) || !!officeMimeType(path);
}

// Preview's "text" fallback is not evidence that an unknown file is text.
export function isTextArtifactName(path: string): boolean {
  const name = path.split("/").pop() ?? "";
  return /\.(mdx?|markdown|txt|csv|tsv|jsonl?|ya?ml|xml|svg|html?|css|[cm]?[jt]sx?|py|sh|sql|toml|mmd|log|rst|tex|go|java|c|cpp|h|rb|rs|php|swift|kt|ini|conf|env)$/i.test(name)
    || /^(readme|license|notice|changelog|authors|makefile|dockerfile|procfile|gemfile|rakefile)$/i.test(name);
}

export function isEditableFileName(name: string): boolean {
  const kind = previewKindForPath(name);
  return isTextArtifactName(name) && (kind === "text" || kind === "markdown" || kind === "mermaid");
}
