/** Matches server `defaultNoteTitle` in lib/db/project-notes.ts. */
export function defaultNoteTitle(now = new Date()): string {
  return now.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/** First-line preview for library list rows (client-side when caching edits). */
export function notePreviewFromMarkdown(markdown: string): string | null {
  const line = markdown
    .replace(/^#+\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return line.length > 0 ? line : null;
}
